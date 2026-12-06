import { promises as fsp } from 'node:fs'
import type { Dirent } from 'node:fs'
import path from 'node:path'
import type {
  DirectoryListing,
  EntryInfo,
  EntryKind,
  FileErrorInfo,
  PathStatus
} from '../shared/types'
import { extensionOf, getTypeLabel } from './file-types'
import { isHiddenEntry } from './hidden'
import { toFileError } from './errors'
import { log, logError } from './logger'

const STAT_CONCURRENCY = 64
const STATUS_CONCURRENCY = 32

function kindFromDirent(dirent: Dirent): EntryKind {
  if (dirent.isSymbolicLink()) return 'symlink'
  if (dirent.isDirectory()) return 'directory'
  if (dirent.isFile()) return 'file'
  return 'other'
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0

  async function run(): Promise<void> {
    while (true) {
      const index = nextIndex++
      if (index >= items.length) return
      results[index] = await worker(items[index], index)
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, items.length)) },
    () => run()
  )
  await Promise.all(workers)
  return results
}

async function entryFromDirent(parentPath: string, dirent: Dirent): Promise<EntryInfo> {
  const fullPath = path.join(parentPath, dirent.name)
  const direntKind = kindFromDirent(dirent)
  const hidden = isHiddenEntry(dirent.name, fullPath)

  let kind = direntKind
  let isDirectory = direntKind === 'directory'
  let isFile = direntKind === 'file'
  let size = 0
  let modifiedMs = 0
  let error: FileErrorInfo | undefined

  try {
    const stats = await fsp.lstat(fullPath)
    if (stats.isSymbolicLink()) {
      kind = 'symlink'
      isDirectory = false
      isFile = false
    } else if (stats.isDirectory()) {
      kind = 'directory'
      isDirectory = true
      isFile = false
    } else if (stats.isFile()) {
      kind = 'file'
      isDirectory = false
      isFile = true
    } else {
      kind = 'other'
      isDirectory = false
      isFile = false
    }
    size = stats.size
    modifiedMs = stats.mtimeMs
  } catch (statError) {
    error = toFileError(statError, fullPath)
  }

  return {
    name: dirent.name,
    path: fullPath,
    parentPath,
    kind,
    isDirectory,
    isFile,
    isSymbolicLink: kind === 'symlink',
    hidden,
    size,
    modifiedMs,
    extension: extensionOf(dirent.name),
    typeLabel: getTypeLabel(dirent.name, kind),
    error
  }
}

export async function listDirectory(inputPath: string): Promise<DirectoryListing> {
  const startedAt = performance.now()
  const absolutePath = path.resolve(inputPath)

  let dirents: Dirent[]
  try {
    dirents = await fsp.readdir(absolutePath, { withFileTypes: true })
  } catch (error) {
    const fileError = toFileError(error, absolutePath)
    log('warn', 'fs', `Directory listing failed for ${absolutePath}: ${fileError.code}`)
    return {
      path: absolutePath,
      entries: [],
      durationMs: Math.round(performance.now() - startedAt),
      error: fileError
    }
  }

  const entries = await mapWithConcurrency(dirents, STAT_CONCURRENCY, (dirent) =>
    entryFromDirent(absolutePath, dirent)
  )

  const durationMs = Math.round(performance.now() - startedAt)
  log('info', 'fs', `Listed ${entries.length} entries in ${durationMs}ms: ${absolutePath}`)
  return { path: absolutePath, entries, durationMs }
}

export async function getPathStatuses(inputPaths: readonly string[]): Promise<PathStatus[]> {
  return mapWithConcurrency(inputPaths, STATUS_CONCURRENCY, async (inputPath) => {
    const absolutePath = path.resolve(inputPath)
    try {
      const stats = await fsp.lstat(absolutePath)
      return {
        path: absolutePath,
        exists: true,
        isDirectory: stats.isDirectory(),
        isSymbolicLink: stats.isSymbolicLink()
      }
    } catch (error) {
      const fileError = toFileError(error, absolutePath)
      if (fileError.kind !== 'not-found') {
        logError('fs', `Path status check failed for ${absolutePath}`, error)
      }
      return {
        path: absolutePath,
        exists: false,
        isDirectory: false,
        isSymbolicLink: false,
        error: fileError
      }
    }
  })
}
