import { promises as fsp, createReadStream } from 'node:fs'
import { Readable } from 'node:stream'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { protocol } from 'electron'
import type { MediaHandle } from '../shared/types'
import { mimeForFile } from './file-types'
import { toFileError } from './errors'
import { log, logError } from './logger'

const SCHEME = 'peek-media'
const TOKEN_TTL_MS = 30 * 60 * 1000

interface MediaRecord {
  path: string
  mime: string
  expiresAt: number
}

const records = new Map<string, MediaRecord>()

export function registerMediaScheme(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      privileges: {
        standard: true,
        secure: true,
        supportFetchAPI: true,
        stream: true,
        corsEnabled: true
      }
    }
  ])
}

function commonHeaders(mime: string): Headers {
  const headers = new Headers()
  headers.set('Content-Type', mime)
  headers.set('Accept-Ranges', 'bytes')
  headers.set('Cache-Control', 'no-store')
  headers.set('X-Content-Type-Options', 'nosniff')
  headers.set('Access-Control-Allow-Origin', '*')
  headers.set('Access-Control-Allow-Headers', 'Range')
  headers.set('Access-Control-Expose-Headers', 'Accept-Ranges, Content-Length, Content-Range')
  return headers
}

function rangeNotSatisfiable(size: number): Response {
  const headers = commonHeaders('text/plain; charset=utf-8')
  headers.set('Content-Range', `bytes */${size}`)
  headers.set('Content-Length', '0')
  return new Response(null, { status: 416, headers })
}

function parseRange(rangeHeader: string, size: number): { start: number; end: number } | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim())
  if (!match) return null
  const [, rawStart, rawEnd] = match
  if (rawStart === '' && rawEnd === '') return null

  let start: number
  let end: number
  if (rawStart === '') {
    const suffixLength = Number.parseInt(rawEnd, 10)
    if (!Number.isFinite(suffixLength) || suffixLength <= 0) return null
    start = Math.max(0, size - suffixLength)
    end = size - 1
  } else {
    start = Number.parseInt(rawStart, 10)
    end = rawEnd === '' ? size - 1 : Number.parseInt(rawEnd, 10)
  }

  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end < start ||
    start >= size
  ) {
    return null
  }
  return { start, end: Math.min(end, size - 1) }
}

export async function registerMediaFile(filePath: string): Promise<MediaHandle> {
  const absolutePath = path.resolve(filePath)
  const stats = await fsp.lstat(absolutePath)
  if (!stats.isFile()) {
    throw new Error('只有普通文件可以预览')
  }

  const token = randomUUID()
  const mime = mimeForFile(path.basename(absolutePath))
  records.set(token, {
    path: absolutePath,
    mime,
    expiresAt: Date.now() + TOKEN_TTL_MS
  })

  return {
    url: `${SCHEME}://media/${token}`,
    token,
    mime,
    size: stats.size
  }
}

export function releaseMedia(token: string): void {
  records.delete(token)
}

async function handleMediaRequest(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: commonHeaders('text/plain; charset=utf-8') })
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405 })
  }

  let token: string
  try {
    token = new URL(request.url).pathname.replace(/^\/+/, '')
  } catch {
    return new Response('Bad Request', { status: 400 })
  }

  const record = records.get(token)
  if (!record) return new Response('Not Found', { status: 404 })
  if (record.expiresAt < Date.now()) {
    records.delete(token)
    return new Response('Gone', { status: 410 })
  }

  let stats
  try {
    stats = await fsp.stat(record.path)
  } catch (error) {
    records.delete(token)
    logError('media', `Media file became unavailable: ${record.path}`, error)
    return new Response('Not Found', { status: 404 })
  }

  if (!stats.isFile()) {
    records.delete(token)
    return new Response('Not Found', { status: 404 })
  }

  const size = stats.size
  const headers = commonHeaders(record.mime)
  headers.set('Content-Disposition', 'inline')
  const rangeHeader = request.headers.get('range')

  if (rangeHeader) {
    const range = parseRange(rangeHeader, size)
    if (!range) return rangeNotSatisfiable(size)
    const length = range.end - range.start + 1
    headers.set('Content-Length', String(length))
    headers.set('Content-Range', `bytes ${range.start}-${range.end}/${size}`)
    if (request.method === 'HEAD') {
      return new Response(null, { status: 206, headers })
    }
    const stream = createReadStream(record.path, {
      start: range.start,
      end: range.end,
      flags: 'r'
    })
    const body = Readable.toWeb(stream) as unknown as ConstructorParameters<typeof Response>[0]
    return new Response(body, {
      status: 206,
      headers
    })
  }

  headers.set('Content-Length', String(size))
  if (request.method === 'HEAD') {
    return new Response(null, { status: 200, headers })
  }
  const stream = createReadStream(record.path, { flags: 'r' })
  const body = Readable.toWeb(stream) as unknown as ConstructorParameters<typeof Response>[0]
  return new Response(body, {
    status: 200,
    headers
  })
}

export function installMediaProtocol(): void {
  protocol.handle(SCHEME, (request) => {
    return handleMediaRequest(request).catch((error) => {
      logError('media', `Media request failed: ${request.url}`, error)
      return new Response('Internal Server Error', { status: 500 })
    })
  })

  const cleanup = setInterval(() => {
    const now = Date.now()
    for (const [token, record] of records) {
      if (record.expiresAt < now) records.delete(token)
    }
  }, 5 * 60 * 1000)
  cleanup.unref()

  log('info', 'media', 'Tokenized read-only media protocol installed')
}

export function describeMediaError(error: unknown): string {
  return toFileError(error).message
}
