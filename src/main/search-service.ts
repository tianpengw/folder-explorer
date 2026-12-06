import { promises as fsp } from 'node:fs'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import type { WebContents } from 'electron'
import type {
  EntryKind,
  SearchEvent,
  SearchResultItem,
  SearchStartRequest,
  SearchStartResult
} from '../shared/types'
import { fileError, toFileError } from './errors'
import { isHiddenEntry } from './hidden'
import { log, logError } from './logger'

const INITIAL_LIMIT = 1000
const LIMIT_STEP = 1000
const RESULT_BATCH_SIZE = 40
const PROGRESS_INTERVAL_MS = 160
const SESSION_LINGER_MS = 60_000

interface PendingDirectory {
  dirPath: string
  entries: Dirent[]
  index: number
}

interface SearchSession {
  id: string
  rootPath: string
  query: string
  queryLower: string
  includeHidden: boolean
  sender: WebContents
  stack: string[]
  pending: PendingDirectory | null
  limit: number
  matched: number
  dirsScanned: number
  entriesScanned: number
  errors: number
  startedAt: number
  lastProgressAt: number
  scanning: boolean
  paused: boolean
  canceled: boolean
  done: boolean
  cleanupTimer?: NodeJS.Timeout
}

const sessions = new Map<string, SearchSession>()

function send(session: SearchSession, event: SearchEvent): void {
  if (session.sender.isDestroyed()) return
  session.sender.send('search:event', event)
}

function elapsed(session: SearchSession): number {
  return Date.now() - session.startedAt
}

function progressEvent(session: SearchSession): SearchEvent {
  return {
    type: 'progress',
    searchId: session.id,
    dirsScanned: session.dirsScanned,
    entriesScanned: session.entriesScanned,
    matched: session.matched,
    elapsedMs: elapsed(session)
  }
}

function maybeSendProgress(session: SearchSession, force = false): void {
  const now = Date.now()
  if (!force && now - session.lastProgressAt < PROGRESS_INTERVAL_MS) return
  session.lastProgressAt = now
  send(session, progressEvent(session))
}

function hasWork(session: SearchSession): boolean {
  return Boolean(session.pending && session.pending.index < session.pending.entries.length) ||
    session.stack.length > 0
}

function kindFromDirent(dirent: Dirent): EntryKind {
  if (dirent.isSymbolicLink()) return 'symlink'
  if (dirent.isDirectory()) return 'directory'
  if (dirent.isFile()) return 'file'
  return 'other'
}

function scheduleCleanup(session: SearchSession): void {
  if (session.cleanupTimer) clearTimeout(session.cleanupTimer)
  session.cleanupTimer = setTimeout(() => {
    sessions.delete(session.id)
  }, SESSION_LINGER_MS)
  session.cleanupTimer.unref()
}

function finish(session: SearchSession): void {
  if (session.done) return
  session.done = true
  session.scanning = false
  maybeSendProgress(session, true)
  send(session, {
    type: 'done',
    searchId: session.id,
    canceled: session.canceled,
    totalMatched: session.matched,
    dirsScanned: session.dirsScanned,
    entriesScanned: session.entriesScanned,
    elapsedMs: elapsed(session),
    errors: session.errors,
    limit: session.limit
  })
  log(
    'info',
    'search',
    `${session.canceled ? 'Canceled' : 'Completed'} search "${session.query}" in ${session.rootPath}: ` +
      `${session.matched} matches, ${session.dirsScanned} directories, ${elapsed(session)}ms`
  )
  scheduleCleanup(session)
}

function pause(session: SearchSession): void {
  session.paused = true
  if (!hasWork(session)) {
    finish(session)
    return
  }
  maybeSendProgress(session, true)
  send(session, {
    type: 'paused',
    searchId: session.id,
    totalMatched: session.matched,
    limit: session.limit,
    hasMore: true,
    dirsScanned: session.dirsScanned,
    entriesScanned: session.entriesScanned,
    elapsedMs: elapsed(session),
    errors: session.errors
  })
}

async function scan(session: SearchSession): Promise<void> {
  if (session.scanning || session.done || session.canceled) return
  session.scanning = true
  let batch: SearchResultItem[] = []
  let lastBatchFlush = Date.now()

  const flush = (force = false): void => {
    if (batch.length === 0) return
    if (!force && batch.length < RESULT_BATCH_SIZE && Date.now() - lastBatchFlush < 80) return
    send(session, { type: 'results', searchId: session.id, items: batch })
    batch = []
    lastBatchFlush = Date.now()
  }

  try {
    while (!session.canceled && !session.paused) {
      if (!session.pending || session.pending.index >= session.pending.entries.length) {
        session.pending = null
        if (session.stack.length === 0) {
          flush(true)
          finish(session)
          return
        }

        const dirPath = session.stack.pop() as string
        try {
          const entries = await fsp.readdir(dirPath, { withFileTypes: true })
          session.dirsScanned += 1
          session.pending = { dirPath, entries, index: 0 }
          maybeSendProgress(session)
          await new Promise<void>((resolve) => setImmediate(resolve))
        } catch (error) {
          session.errors += 1
          const fileErrorInfo = toFileError(error, dirPath)
          if (fileErrorInfo.kind !== 'not-found' && fileErrorInfo.kind !== 'permission') {
            logError('search', `Unable to read directory ${dirPath}`, error)
          }
          maybeSendProgress(session)
          continue
        }
      }

      const pending = session.pending
      if (!pending) continue

      const dirent = pending.entries[pending.index++]
      session.entriesScanned += 1

      const fullPath = path.join(pending.dirPath, dirent.name)
      const kind = kindFromDirent(dirent)
      const isSymbolicLink = dirent.isSymbolicLink()
      const isDirectory = kind === 'directory'

      if (!session.includeHidden && isHiddenEntry(dirent.name, fullPath)) {
        if (session.canceled || session.paused) break
        continue
      }

      if (isDirectory && !isSymbolicLink) {
        session.stack.push(fullPath)
      }

      const normalizedName = dirent.name.normalize('NFC').toLowerCase()
      if (normalizedName.includes(session.queryLower)) {
        if (session.matched < session.limit) {
          batch.push({
            name: dirent.name,
            path: fullPath,
            parentPath: pending.dirPath,
            kind,
            isDirectory,
            isSymbolicLink
          })
          session.matched += 1
        }

        if (session.matched >= session.limit) {
          flush(true)
          pause(session)
          return
        }
      }

      if (batch.length >= RESULT_BATCH_SIZE) {
        flush(true)
        maybeSendProgress(session)
        await new Promise<void>((resolve) => setImmediate(resolve))
      }
    }

    flush(true)
    if (session.canceled) {
      finish(session)
    } else if (session.paused) {
      pause(session)
    }
  } catch (error) {
    flush(true)
    logError('search', `Search failed in ${session.rootPath}`, error)
    send(session, {
      type: 'error',
      searchId: session.id,
      error: fileError('unknown', 'SEARCH_FAILED', '搜索过程中发生错误', session.rootPath)
    })
    finish(session)
  } finally {
    session.scanning = false
  }
}

export async function startSearch(
  request: SearchStartRequest,
  sender: WebContents
): Promise<SearchStartResult> {
  if (sessions.has(request.searchId)) {
    throw new Error('搜索会话标识重复')
  }

  const rootPath = path.resolve(request.rootPath)
  const query = request.query.trim()
  if (!query) throw new Error('请输入搜索关键词')
  if (query.length > 200) throw new Error('搜索关键词过长')

  let stats
  try {
    stats = await fsp.stat(rootPath)
  } catch (error) {
    throw new Error(toFileError(error, rootPath).message)
  }
  if (!stats.isDirectory()) throw new Error('搜索根路径不是文件夹')

  const session: SearchSession = {
    id: request.searchId,
    rootPath,
    query,
    queryLower: query.normalize('NFC').toLowerCase(),
    includeHidden: request.includeHidden,
    sender,
    stack: [rootPath],
    pending: null,
    limit: INITIAL_LIMIT,
    matched: 0,
    dirsScanned: 0,
    entriesScanned: 0,
    errors: 0,
    startedAt: Date.now(),
    lastProgressAt: 0,
    scanning: false,
    paused: false,
    canceled: false,
    done: false
  }
  sessions.set(session.id, session)

  send(session, {
    type: 'started',
    searchId: session.id,
    rootPath,
    query,
    limit: session.limit,
    startedAt: session.startedAt
  })

  setTimeout(() => {
    void scan(session)
  }, 20)

  return { searchId: session.id, limit: session.limit }
}

export async function loadMoreSearch(searchId: string): Promise<void> {
  const session = sessions.get(searchId)
  if (!session || session.done || session.canceled) return
  session.limit += LIMIT_STEP
  if (session.paused) {
    session.paused = false
    void scan(session)
  } else if (!session.scanning) {
    void scan(session)
  }
}

export async function cancelSearch(searchId: string): Promise<void> {
  const session = sessions.get(searchId)
  if (!session || session.done) return
  session.canceled = true
  session.paused = false
  if (!session.scanning) {
    finish(session)
  }
}

export function cancelSearchesForSender(sender: WebContents): void {
  for (const session of sessions.values()) {
    if (session.sender.id === sender.id && !session.done) {
      session.canceled = true
      if (!session.scanning) finish(session)
    }
  }
}
