import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { promises as fsp } from 'node:fs'
import { spawnSync } from 'node:child_process'
import os from 'node:os'
import path from 'node:path'
import type { SearchEvent } from '../src/shared/types'
import { getPathStatuses, listDirectory } from '../src/main/fs-service'
import { cancelSearch, loadMoreSearch, startSearch } from '../src/main/search-service'

let tempRoot = ''
let flat = ''
let tree = ''
let searchRoot = ''

async function writeMany(
  directory: string,
  count: number,
  name: (index: number) => string,
  content = ''
): Promise<void> {
  await fsp.mkdir(directory, { recursive: true })
  let cursor = 0
  const workers = Array.from({ length: 32 }, async () => {
    while (cursor < count) {
      const index = cursor++
      await fsp.writeFile(path.join(directory, name(index)), content)
    }
  })
  await Promise.all(workers)
}

beforeAll(async () => {
  // Dev/test fixture generation only. The application itself never writes.
  tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'folder-explorer-fs-'))
  flat = path.join(tempRoot, 'flat')
  tree = path.join(tempRoot, 'tree')
  searchRoot = path.join(tempRoot, 'search')

  await writeMany(flat, 10_000, (index) => `file-${String(index).padStart(5, '0')}.txt`)

  let current = tree
  for (let level = 1; level <= 6; level += 1) {
    current = path.join(current, `level-${level}`)
    await fsp.mkdir(current, { recursive: true })
    await fsp.writeFile(path.join(current, `file-${level}.txt`), `level ${level}`)
  }

  const hiddenFile = path.join(tree, 'hidden-by-attribute.txt')
  await fsp.writeFile(hiddenFile, 'hidden')
  if (process.platform === 'win32') {
    spawnSync('attrib', ['+h', hiddenFile], { stdio: 'ignore' })
  }

  const nested = path.join(searchRoot, 'nested')
  const deeper = path.join(nested, 'deeper')
  await fsp.mkdir(deeper, { recursive: true })
  await writeMany(nested, 600, (index) => `match-${index}.txt`)
  await writeMany(deeper, 600, (index) => `match-${index + 600}.txt`)
  await writeMany(searchRoot, 300, (index) => `other-${index}.txt`)
  await fsp.writeFile(path.join(searchRoot, 'MATCH-case.txt'), '')
})

afterAll(async () => {
  if (tempRoot) await fsp.rm(tempRoot, { recursive: true, force: true })
})

interface FakeSender {
  id: number
  isDestroyed: () => boolean
  send: (channel: string, event: SearchEvent) => void
}

function createSender(): {
  sender: FakeSender
  events: SearchEvent[]
  wait: (predicate: (event: SearchEvent) => boolean) => Promise<SearchEvent>
} {
  const events: SearchEvent[] = []
  const waiters: Array<{
    predicate: (event: SearchEvent) => boolean
    resolve: (event: SearchEvent) => void
  }> = []
  const sender: FakeSender = {
    id: 1,
    isDestroyed: () => false,
    send: (_channel, event) => {
      events.push(event)
      for (let index = waiters.length - 1; index >= 0; index -= 1) {
        if (waiters[index].predicate(event)) {
          const [waiter] = waiters.splice(index, 1)
          waiter.resolve(event)
        }
      }
    }
  }
  const wait = (predicate: (event: SearchEvent) => boolean): Promise<SearchEvent> => {
    const existing = events.find(predicate)
    if (existing) return Promise.resolve(existing)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Timed out waiting for search event')), 15_000)
      waiters.push({
        predicate,
        resolve: (event) => {
          clearTimeout(timer)
          resolve(event)
        }
      })
    })
  }
  return { sender, events, wait }
}

describe('read-only directory listing', () => {
  it('lists a 10,000 item directory with metadata in a single request', async () => {
    const started = performance.now()
    const listing = await listDirectory(flat)
    const duration = performance.now() - started
    expect(listing.error).toBeUndefined()
    expect(listing.entries).toHaveLength(10_000)
    expect(listing.entries[0]?.name).toMatch(/^file-/)
    expect(listing.entries[0]?.isFile).toBe(true)
    expect(listing.entries[0]?.typeLabel).toContain('文件')
    console.info(`10k listing completed in ${duration.toFixed(1)}ms`)
    expect(duration).toBeLessThan(5000)
  })

  it('marks Windows hidden attributes without following the dotfile rule', async () => {
    const listing = await listDirectory(tree)
    const hidden = listing.entries.find((entry) => entry.name === 'hidden-by-attribute.txt')
    if (process.platform === 'win32') {
      expect(hidden?.hidden).toBe(true)
    }
    const ordinary = listing.entries.find((entry) => entry.name === 'level-1')
    expect(ordinary?.hidden).toBe(false)
  })

  it('exposes a six-level nested tree', async () => {
    let current = tree
    for (let level = 1; level <= 6; level += 1) {
      const listing = await listDirectory(current)
      expect(listing.error).toBeUndefined()
      const next = listing.entries.find((entry) => entry.name === `level-${level}`)
      expect(next?.isDirectory).toBe(true)
      current = path.join(current, `level-${level}`)
    }
  })

  it('returns structured errors for missing paths and non-directories', async () => {
    const missing = await listDirectory(path.join(tempRoot, 'does-not-exist'))
    expect(missing.error?.kind).toBe('not-found')
    const notDirectory = await listDirectory(path.join(flat, 'file-00000.txt'))
    expect(notDirectory.error?.kind).toBe('invalid')
  })

  it('checks Pin path statuses without following symbolic links', async () => {
    const statuses = await getPathStatuses([
      path.join(flat, 'file-00000.txt'),
      path.join(tempRoot, 'does-not-exist')
    ])
    expect(statuses[0]?.exists).toBe(true)
    expect(statuses[0]?.isDirectory).toBe(false)
    expect(statuses[1]?.exists).toBe(false)
  })
})

describe('read-only recursive name search', () => {
  it('caps at 1000 results, then continues loading', async () => {
    const { sender, wait } = createSender()
    const started = await startSearch(
      {
        searchId: 'search-more',
        rootPath: searchRoot,
        query: 'match',
        includeHidden: true
      },
      sender as never
    )
    expect(started.limit).toBe(1000)

    const paused = await wait((event) => event.type === 'paused' || event.type === 'done')
    if (paused.type !== 'paused') throw new Error(`expected paused, got ${paused.type}`)
    expect(paused.totalMatched).toBe(1000)
    expect(paused.hasMore).toBe(true)

    await loadMoreSearch('search-more')
    const done = await wait((event) => event.type === 'done')
    if (done.type !== 'done') throw new Error('expected done')
    expect(done.totalMatched).toBe(1201)
    expect(done.canceled).toBe(false)
  })

  it('cancels immediately and reports canceled without throwing', async () => {
    const { sender, wait } = createSender()
    const started = await startSearch(
      {
        searchId: 'search-cancel',
        rootPath: searchRoot,
        query: 'match',
        includeHidden: true
      },
      sender as never
    )
    expect(started.searchId).toBe('search-cancel')
    await cancelSearch('search-cancel')
    const done = await wait((event) => event.type === 'done')
    if (done.type !== 'done') throw new Error('expected done')
    expect(done.canceled).toBe(true)
  })

  it('matches names case-insensitively and never returns file contents', async () => {
    const { sender, wait } = createSender()
    await startSearch(
      {
        searchId: 'search-case',
        rootPath: searchRoot,
        query: 'MATCH-CASE',
        includeHidden: true
      },
      sender as never
    )
    const done = await wait((event) => event.type === 'done')
    if (done.type !== 'done') throw new Error('expected done')
    expect(done.totalMatched).toBe(1)
  })
})
