import type {
  ColumnVisibility,
  ColumnWidths,
  EntryKind,
  PaneLayout,
  PanePersistedState,
  PersistedWorkspace,
  PinItem,
  SortKey,
  ThemePreference
} from '@shared/types'
import { formatRelative } from './format'

export const WORKSPACE_KEY = 'fe.workspace.v1'
export const PANE_KEY_PREFIX = 'fe.pane.v1.'

const MAX_PANES = 4
const DEFAULT_DEPTH = 3
const DEFAULT_PREVIEW_BYTES = 512 * 1024
const MIN_PREVIEW_BYTES = 64 * 1024
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024
const MAX_PATH_ENTRIES = 50_000

export function newId(): string {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID()
  } catch {
    // Fall through.
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export function defaultColumns(): ColumnVisibility {
  return { type: true, size: true, modified: true, flags: true }
}

export function defaultColumnWidths(): ColumnWidths {
  return { name: null, type: 88, size: 80, modified: 128, flags: 76 }
}

export function defaultPaneConfig(id: string, rootPath: string | null = null): PanePersistedState {
  return {
    version: 1,
    id,
    rootPath,
    history: rootPath ? [rootPath] : [],
    historyIndex: rootPath ? 0 : -1,
    depth: DEFAULT_DEPTH,
    displayMode: 'all',
    hideHidden: true,
    includeText: '',
    excludeText: '',
    excludeCaseSensitive: false,
    sort: { key: 'name', direction: 'asc' },
    columns: defaultColumns(),
    columnWidths: defaultColumnWidths(),
    scrollTop: 0,
    expandedPaths: [],
    collapsedPaths: []
  }
}

export function defaultWorkspace(): PersistedWorkspace {
  const paneId = newId()
  return {
    version: 1,
    theme: 'system',
    previewMaxBytes: DEFAULT_PREVIEW_BYTES,
    pinSidebarCollapsed: false,
    layout: 'columns',
    paneIds: [paneId],
    paneWidths: [100],
    gridWidths: [50, 50],
    gridHeights: [50, 50],
    pins: []
  }
}

function readJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key)
    if (!raw) return null
    return JSON.parse(raw) as unknown
  } catch {
    return null
  }
}

function writeJson(key: string, value: unknown): boolean {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object'
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.floor(value)))
    : fallback
}

function stringArray(value: unknown, max = MAX_PATH_ENTRIES): string[] {
  if (!Array.isArray(value)) return []
  const result: string[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0 || item.length > 32_767) continue
    if (seen.has(item)) continue
    seen.add(item)
    result.push(item)
    if (result.length >= max) break
  }
  return result
}

function sanitizeTheme(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

function sanitizeLayout(value: unknown): PaneLayout {
  return value === 'grid' ? 'grid' : 'columns'
}

function sanitizeEntryKind(value: unknown): EntryKind {
  return value === 'directory' || value === 'file' || value === 'symlink' || value === 'other'
    ? value
    : 'file'
}

function sanitizePins(value: unknown): PinItem[] {
  if (!Array.isArray(value)) return []
  const pins: PinItem[] = []
  const seen = new Set<string>()
  for (const item of value) {
    if (!isRecord(item)) continue
    if (typeof item.path !== 'string' || item.path.length === 0 || item.path.length > 32_767) {
      continue
    }
    if (seen.has(item.path)) continue
    seen.add(item.path)
    const addedAt =
      typeof item.addedAt === 'number' && Number.isFinite(item.addedAt) ? item.addedAt : Date.now()
    pins.push({
      id: typeof item.id === 'string' && item.id.length > 0 ? item.id : newId(),
      path: item.path,
      kind: sanitizeEntryKind(item.kind),
      displayName:
        typeof item.displayName === 'string' && item.displayName.length > 0
          ? item.displayName
          : item.path.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || item.path,
      isDirectory: Boolean(item.isDirectory),
      addedAt,
      addedAtLabel:
        typeof item.addedAtLabel === 'string' && item.addedAtLabel.length > 0
          ? item.addedAtLabel
          : formatRelative(addedAt)
    })
    if (pins.length >= 500) break
  }
  return pins
}

function normalizeWidths(value: unknown, count: number): number[] {
  if (count <= 0) return []
  if (Array.isArray(value) && value.length === count) {
    const widths = value.map((width) =>
      typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : 0
    )
    const sum = widths.reduce((total, width) => total + width, 0)
    if (sum > 0) return widths.map((width) => (width / sum) * 100)
  }
  return Array.from({ length: count }, () => 100 / count)
}

function normalizePair(value: unknown): number[] {
  if (Array.isArray(value) && value.length === 2) {
    const first = value[0]
    const second = value[1]
    if (
      typeof first === 'number' &&
      Number.isFinite(first) &&
      first > 0 &&
      typeof second === 'number' &&
      Number.isFinite(second) &&
      second > 0
    ) {
      const sum = first + second
      return [(first / sum) * 100, (second / sum) * 100]
    }
  }
  return [50, 50]
}

function sanitizeColumnWidths(value: unknown): ColumnWidths {
  const record = isRecord(value) ? value : {}
  const fallback = defaultColumnWidths()
  const numeric = (input: unknown, min: number, max: number, guard: number): number =>
    typeof input === 'number' && Number.isFinite(input)
      ? Math.min(max, Math.max(min, Math.round(input)))
      : guard
  const rawName = record.name
  const name =
    typeof rawName === 'number' && Number.isFinite(rawName)
      ? Math.min(900, Math.max(140, Math.round(rawName)))
      : rawName === null
        ? null
        : fallback.name
  return {
    name,
    type: numeric(record.type, 56, 400, fallback.type),
    size: numeric(record.size, 56, 400, fallback.size),
    modified: numeric(record.modified, 80, 400, fallback.modified),
    flags: numeric(record.flags, 56, 300, fallback.flags)
  }
}

export function loadWorkspace(): PersistedWorkspace {
  const parsed = readJson(WORKSPACE_KEY)
  if (!isRecord(parsed)) return defaultWorkspace()

  const rawPaneIds = Array.isArray(parsed.paneIds)
    ? parsed.paneIds.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : []
  const paneIds = Array.from(new Set(rawPaneIds)).slice(0, MAX_PANES)
  if (paneIds.length === 0) paneIds.push(newId())

  return {
    version: 1,
    theme: sanitizeTheme(parsed.theme),
    previewMaxBytes: clampNumber(
      parsed.previewMaxBytes,
      MIN_PREVIEW_BYTES,
      MAX_PREVIEW_BYTES,
      DEFAULT_PREVIEW_BYTES
    ),
    pinSidebarCollapsed: Boolean(parsed.pinSidebarCollapsed),
    layout: sanitizeLayout(parsed.layout),
    paneIds,
    paneWidths: normalizeWidths(parsed.paneWidths, paneIds.length),
    gridWidths: normalizePair(parsed.gridWidths),
    gridHeights: normalizePair(parsed.gridHeights),
    pins: sanitizePins(parsed.pins)
  }
}

export function saveWorkspace(workspace: PersistedWorkspace): boolean {
  return writeJson(WORKSPACE_KEY, workspace)
}

export function paneStorageKey(id: string): string {
  return `${PANE_KEY_PREFIX}${id}`
}

export function loadPaneConfig(id: string): PanePersistedState {
  const fallback = defaultPaneConfig(id)
  const parsed = readJson(paneStorageKey(id))
  if (!isRecord(parsed)) return fallback

  const rootPath =
    typeof parsed.rootPath === 'string' && parsed.rootPath.length > 0 ? parsed.rootPath : null
  const history = stringArray(parsed.history, 200)
  if (rootPath && !history.includes(rootPath)) history.push(rootPath)
  if (!rootPath) history.length = 0

  let historyIndex = clampNumber(parsed.historyIndex, -1, Math.max(-1, history.length - 1), -1)
  if (history.length > 0 && historyIndex < 0) historyIndex = history.length - 1
  if (history.length === 0) historyIndex = -1

  const sortKey: SortKey =
    parsed.sort && isRecord(parsed.sort) && typeof parsed.sort.key === 'string' &&
    ['name', 'type', 'size', 'modified', 'flags'].includes(parsed.sort.key)
      ? (parsed.sort.key as SortKey)
      : 'name'
  const sortDirection =
    parsed.sort && isRecord(parsed.sort) && parsed.sort.direction === 'desc' ? 'desc' : 'asc'

  const columns = parsed.columns && isRecord(parsed.columns) ? parsed.columns : {}
  return {
    version: 1,
    id,
    rootPath,
    history,
    historyIndex,
    depth: clampNumber(parsed.depth, 1, 10, DEFAULT_DEPTH),
    displayMode: parsed.displayMode === 'folders' ? 'folders' : 'all',
    hideHidden: typeof parsed.hideHidden === 'boolean' ? parsed.hideHidden : true,
    includeText:
      typeof parsed.includeText === 'string' ? parsed.includeText.slice(0, 2_000) : '',
    excludeText:
      typeof parsed.excludeText === 'string' ? parsed.excludeText.slice(0, 2_000) : '',
    excludeCaseSensitive: Boolean(parsed.excludeCaseSensitive),
    sort: { key: sortKey, direction: sortDirection },
    columns: {
      type: typeof columns.type === 'boolean' ? columns.type : true,
      size: typeof columns.size === 'boolean' ? columns.size : true,
      modified: typeof columns.modified === 'boolean' ? columns.modified : true,
      flags: typeof columns.flags === 'boolean' ? columns.flags : true
    },
    columnWidths: sanitizeColumnWidths(parsed.columnWidths),
    scrollTop: clampNumber(parsed.scrollTop, 0, 10_000_000, 0),
    expandedPaths: stringArray(parsed.expandedPaths),
    collapsedPaths: stringArray(parsed.collapsedPaths)
  }
}

export function savePaneConfig(config: PanePersistedState): boolean {
  return writeJson(paneStorageKey(config.id), config)
}

export function removePaneConfig(id: string): void {
  try {
    window.localStorage.removeItem(paneStorageKey(id))
  } catch {
    // Ignore storage failures; the runtime state is still correct.
  }
}
