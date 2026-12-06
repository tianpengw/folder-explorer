/**
 * Shared, serializable contracts for the main process, preload bridge and
 * renderer. Keep this file free of Node and DOM-specific imports.
 */

export type FileErrorKind =
  | 'permission'
  | 'not-found'
  | 'busy'
  | 'unsupported'
  | 'encrypted'
  | 'invalid'
  | 'too-large'
  | 'unknown'

export interface FileErrorInfo {
  code: string
  message: string
  kind: FileErrorKind
  path?: string
}

export type EntryKind = 'directory' | 'file' | 'symlink' | 'other'

export interface EntryInfo {
  name: string
  path: string
  parentPath: string
  kind: EntryKind
  isDirectory: boolean
  isFile: boolean
  isSymbolicLink: boolean
  hidden: boolean
  size: number
  modifiedMs: number
  extension: string
  typeLabel: string
  /** Set when lstat was denied or failed for this specific entry. */
  error?: FileErrorInfo
}

export interface DirectoryListing {
  path: string
  entries: EntryInfo[]
  durationMs: number
  error?: FileErrorInfo
}

export interface PathStatus {
  path: string
  exists: boolean
  isDirectory: boolean
  isSymbolicLink: boolean
  error?: FileErrorInfo
}

export interface MediaHandle {
  /** App-internal, tokenized URL. It never contains the raw filesystem path. */
  url: string
  token: string
  mime: string
  size: number
}

export type OfficeType = 'docx' | 'xlsx' | 'pptx'

export interface OfficeParagraphBlock {
  type: 'paragraph'
  text: string
}

export interface OfficeTableBlock {
  type: 'table'
  rows: string[][]
}

export type OfficeBlock = OfficeParagraphBlock | OfficeTableBlock

export interface OfficeSection {
  id: string
  label: string
  note?: string
  blocks: OfficeBlock[]
}

export interface TextPreview {
  kind: 'text'
  path: string
  text: string
  encoding: string
  truncated: boolean
  bytesRead: number
  totalBytes: number
  maxBytes: number
  warnings: string[]
}

export interface ImagePreview {
  kind: 'image'
  path: string
  media: MediaHandle
}

export interface PdfPreview {
  kind: 'pdf'
  path: string
  media: MediaHandle
  totalBytes: number
}

export interface VideoPreview {
  kind: 'video'
  path: string
  media: MediaHandle
  totalBytes: number
}

export interface OfficePreview {
  kind: 'office'
  path: string
  officeType: OfficeType
  sections: OfficeSection[]
  warnings: string[]
  totalBytes: number
  truncated: boolean
}

export interface UnsupportedPreview {
  kind: 'unsupported'
  path: string
  message: string
  detail?: string
}

export interface PreviewError {
  kind: 'error'
  path: string
  error: FileErrorInfo
}

export type PreviewResult =
  | TextPreview
  | ImagePreview
  | PdfPreview
  | VideoPreview
  | OfficePreview
  | UnsupportedPreview
  | PreviewError

export interface PreviewRequest {
  path: string
  maxTextBytes: number
}

/** Opens the preview in its own child window so it can be moved outside the main window. */
export interface DetachPreviewRequest {
  path: string
  maxTextBytes: number
  theme: ThemePreference
  /** Optional initial size in CSS pixels. */
  width?: number
  height?: number
  /** Panel offset inside the main window, used to place the new window there. */
  offsetX?: number
  offsetY?: number
}

export type SortKey = 'name' | 'type' | 'size' | 'modified' | 'flags'
export type SortDirection = 'asc' | 'desc'
export type DisplayMode = 'folders' | 'all'
export type PaneLayout = 'columns' | 'grid'
export type ThemePreference = 'system' | 'light' | 'dark'

export interface SortState {
  key: SortKey
  direction: SortDirection
}

export interface ColumnVisibility {
  type: boolean
  size: boolean
  modified: boolean
  flags: boolean
}

/** Per-pane column widths in CSS pixels; `name: null` keeps the name column flexible. */
export interface ColumnWidths {
  name: number | null
  type: number
  size: number
  modified: number
  flags: number
}

export interface PanePersistedState {
  version: 1
  id: string
  rootPath: string | null
  history: string[]
  historyIndex: number
  depth: number
  displayMode: DisplayMode
  hideHidden: boolean
  includeText: string
  excludeText: string
  excludeCaseSensitive: boolean
  sort: SortState
  columns: ColumnVisibility
  columnWidths: ColumnWidths
  scrollTop: number
  expandedPaths: string[]
  collapsedPaths: string[]
}

export interface PinItem {
  id: string
  path: string
  kind: EntryKind
  displayName: string
  isDirectory: boolean
  addedAt: number
  addedAtLabel: string
}

export interface PersistedWorkspace {
  version: 1
  theme: ThemePreference
  previewMaxBytes: number
  pinSidebarCollapsed: boolean
  layout: PaneLayout
  paneIds: string[]
  paneWidths: number[]
  /** Two percentages for the grid layout's columns (sum 100). */
  gridWidths: number[]
  /** Two percentages for the grid layout's rows (sum 100). */
  gridHeights: number[]
  pins: PinItem[]
}

export interface AppInfo {
  platform: string
  isWindows: boolean
  isMac: boolean
  appVersion: string
  electronVersion: string
}

export interface SearchResultItem {
  name: string
  path: string
  parentPath: string
  kind: EntryKind
  isDirectory: boolean
  isSymbolicLink: boolean
}

export interface SearchStartRequest {
  /** Renderer-generated id so events can be correlated before invoke resolves. */
  searchId: string
  rootPath: string
  query: string
  includeHidden: boolean
}

export interface SearchStartResult {
  searchId: string
  limit: number
}

export type SearchEvent =
  | {
      type: 'started'
      searchId: string
      rootPath: string
      query: string
      limit: number
      startedAt: number
    }
  | {
      type: 'progress'
      searchId: string
      dirsScanned: number
      entriesScanned: number
      matched: number
      elapsedMs: number
    }
  | {
      type: 'results'
      searchId: string
      items: SearchResultItem[]
    }
  | {
      type: 'paused'
      searchId: string
      totalMatched: number
      limit: number
      hasMore: boolean
      dirsScanned: number
      entriesScanned: number
      elapsedMs: number
      errors: number
    }
  | {
      type: 'done'
      searchId: string
      canceled: boolean
      totalMatched: number
      dirsScanned: number
      entriesScanned: number
      elapsedMs: number
      errors: number
      limit: number
    }
  | {
      type: 'error'
      searchId: string
      error: FileErrorInfo
    }

export type LogLevel = 'info' | 'warn' | 'error'

export interface LogEntry {
  id: number
  time: number
  level: LogLevel
  scope: string
  message: string
}

export interface RevealResult {
  ok: boolean
  error?: FileErrorInfo
}

export interface DesktopApi {
  getAppInfo: () => Promise<AppInfo>
  selectDirectory: (defaultPath?: string) => Promise<string | null>
  listDirectory: (path: string) => Promise<DirectoryListing>
  getPathStatuses: (paths: string[]) => Promise<PathStatus[]>
  openPreview: (request: PreviewRequest) => Promise<PreviewResult>
  detachPreview: (request: DetachPreviewRequest) => Promise<void>
  releaseMedia: (token: string) => Promise<void>
  startSearch: (request: SearchStartRequest) => Promise<SearchStartResult>
  loadMoreSearch: (searchId: string) => Promise<void>
  cancelSearch: (searchId: string) => Promise<void>
  onSearchEvent: (listener: (event: SearchEvent) => void) => () => void
  revealInFileManager: (path: string) => Promise<RevealResult>
  copyText: (text: string) => Promise<void>
  /** Mirrors the UI theme onto the native window frame and Chromium UI. */
  setThemeSource: (theme: ThemePreference) => Promise<void>
  getLogs: () => Promise<LogEntry[]>
}
