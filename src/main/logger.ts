import type { LogEntry, LogLevel } from '../shared/types'

const MAX_ENTRIES = 600
const entries: LogEntry[] = []
let nextId = 1

export function log(level: LogLevel, scope: string, message: string): void {
  const entry: LogEntry = {
    id: nextId++,
    time: Date.now(),
    level,
    scope,
    message
  }
  entries.push(entry)
  if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES)

  const line = `[${new Date(entry.time).toISOString()}] [${level}] [${scope}] ${message}`
  if (level === 'error') console.error(line)
  else if (level === 'warn') console.warn(line)
  else console.info(line)
}

export function logError(scope: string, message: string, error: unknown): void {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error)
  log('error', scope, `${message} — ${detail}`)
}

export function getRecentLogs(): LogEntry[] {
  return entries.slice()
}
