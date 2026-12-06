import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react'
import {
  AlertCircle,
  ClipboardCopy,
  Eye,
  ExternalLink,
  FolderOpen,
  Pin,
  PinOff,
  RefreshCw
} from 'lucide-react'
import type {
  AppInfo,
  ColumnVisibility,
  ColumnWidths,
  DisplayMode,
  EntryInfo,
  FileErrorInfo,
  PinItem,
  SearchEvent,
  SearchResultItem,
  SortKey,
  SortState
} from '@shared/types'
import { parseExclusionTerms, nextSortState } from '../lib/filters'
import { pathBaseName, parentPathOf } from '../lib/format'
import { newId, loadPaneConfig, savePaneConfig } from '../lib/storage'
import { subscribeSearchEvents } from '../lib/searchBus'
import type { PanePersistedState } from '@shared/types'
import type { TreeNodeState } from '../types/pane'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { PaneToolbar } from './PaneToolbar'
import {
  SearchPanel,
  type SearchProgress,
  type SearchState
} from './SearchPanel'
import { Spinner } from './Spinner'
import { TreeView } from './TreeView'

export interface PaneProps {
  id: string
  paneNumber: number
  canClose: boolean
  appInfo: AppInfo | null
  pins: readonly PinItem[]
  onClose: () => void
  onOpenPreview: (path: string, name: string, originPaneId: string) => void
  onTogglePin: (entry: EntryInfo) => void
  onCopyPaths: (paths: string[], parent?: boolean) => void
  onReveal: (path: string) => void
  onToast: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void
}

const EMPTY_PROGRESS: SearchProgress = {
  dirsScanned: 0,
  entriesScanned: 0,
  matched: 0,
  elapsedMs: 0
}

function createSearchState(): SearchState {
  return {
    status: 'idle',
    query: '',
    searchId: null,
    items: [],
    selected: new Set(),
    limit: 1000,
    hasMore: false,
    errors: 0,
    progress: EMPTY_PROGRESS,
    error: null
  }
}

function rootEntryFor(rootPath: string): EntryInfo {
  return {
    name: pathBaseName(rootPath),
    path: rootPath,
    parentPath: parentPathOf(rootPath),
    kind: 'directory',
    isDirectory: true,
    isFile: false,
    isSymbolicLink: false,
    hidden: false,
    size: 0,
    modifiedMs: 0,
    extension: '',
    typeLabel: '文件夹'
  }
}

function ipcError(error: unknown, path: string): FileErrorInfo {
  return {
    code: 'IPC_ERROR',
    kind: 'unknown',
    message: error instanceof Error ? error.message : String(error),
    path
  }
}

function mergePaths(...lists: string[][]): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const list of lists) {
    for (const item of list) {
      if (seen.has(item)) continue
      seen.add(item)
      result.push(item)
    }
  }
  return result
}

export function Pane({
  id,
  paneNumber,
  canClose,
  appInfo,
  pins,
  onClose,
  onOpenPreview,
  onTogglePin,
  onCopyPaths,
  onReveal,
  onToast
}: PaneProps): React.JSX.Element {
  const [config, setConfig] = useState<PanePersistedState>(() => loadPaneConfig(id))
  const configRef = useRef(config)
  configRef.current = config

  const [nodes, setNodes] = useState<Record<string, TreeNodeState>>({})
  const nodesRef = useRef(nodes)
  nodesRef.current = nodes
  const [rootStatus, setRootStatus] = useState<'idle' | 'loading' | 'loaded' | 'error'>('idle')
  const [rootError, setRootError] = useState<FileErrorInfo | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [selection, setSelection] = useState<Set<string>>(new Set())
  const [activePath, setActivePath] = useState<string | null>(config.rootPath)
  const [filterOpen, setFilterOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [searchState, setSearchState] = useState<SearchState>(createSearchState)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    entry: EntryInfo
  } | null>(null)

  const generationRef = useRef(0)
  const loadingPathsRef = useRef<Set<string>>(new Set())
  const scrollTopRef = useRef(config.scrollTop)
  const scrollSaveTimerRef = useRef<number | null>(null)
  const activeSearchIdRef = useRef<string | null>(null)

  const platform = appInfo?.platform ?? 'win32'
  const rootPath = config.rootPath
  const expandedSet = useMemo(() => new Set(config.expandedPaths), [config.expandedPaths])
  const collapsedSet = useMemo(() => new Set(config.collapsedPaths), [config.collapsedPaths])
  const includeTerms = useMemo(() => parseExclusionTerms(config.includeText), [config.includeText])
  const exclusionTerms = useMemo(() => parseExclusionTerms(config.excludeText), [config.excludeText])
  const pinnedPaths = useMemo(() => new Set(pins.map((pin) => pin.path)), [pins])

  const persistNow = useCallback((): void => {
    savePaneConfig({ ...configRef.current, scrollTop: scrollTopRef.current })
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(() => persistNow(), 320)
    return () => window.clearTimeout(timer)
  }, [config, persistNow])

  useEffect(() => {
    return () => {
      if (scrollSaveTimerRef.current !== null) {
        window.clearTimeout(scrollSaveTimerRef.current)
      }
      persistNow()
    }
  }, [persistNow])

  const updateConfig = useCallback(
    (update: (previous: PanePersistedState) => PanePersistedState): void => {
      setConfig((previous) => {
        const next = update(previous)
        configRef.current = next
        return next
      })
    },
    []
  )

  const cancelActiveSearch = useCallback((): void => {
    const searchId = activeSearchIdRef.current
    if (searchId) {
      void window.desktop.cancelSearch(searchId).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    return () => {
      const searchId = activeSearchIdRef.current
      activeSearchIdRef.current = null
      if (searchId) void window.desktop.cancelSearch(searchId).catch(() => undefined)
    }
  }, [])

  useEffect(() => {
    return subscribeSearchEvents((event: SearchEvent) => {
      if (event.searchId !== activeSearchIdRef.current) return
      setSearchState((previous) => {
        switch (event.type) {
          case 'started':
            return { ...previous, status: 'scanning', limit: event.limit }
          case 'progress':
            return {
              ...previous,
              status: previous.status === 'starting' ? 'scanning' : previous.status,
              progress: {
                dirsScanned: event.dirsScanned,
                entriesScanned: event.entriesScanned,
                matched: event.matched,
                elapsedMs: event.elapsedMs
              }
            }
          case 'results': {
            if (event.items.length === 0) return previous
            const known = new Set(previous.items.map((item) => item.path))
            const additions = event.items.filter((item) => !known.has(item.path))
            if (additions.length === 0) return previous
            return {
              ...previous,
              status: previous.status === 'starting' ? 'scanning' : previous.status,
              items: [...previous.items, ...additions],
              progress: {
                ...previous.progress,
                matched: previous.progress.matched + additions.length
              }
            }
          }
          case 'paused':
            return {
              ...previous,
              status: 'paused',
              limit: event.limit,
              hasMore: event.hasMore,
              errors: event.errors,
              progress: {
                dirsScanned: event.dirsScanned,
                entriesScanned: event.entriesScanned,
                matched: event.totalMatched,
                elapsedMs: event.elapsedMs
              }
            }
          case 'done':
            return {
              ...previous,
              status: event.canceled ? 'canceled' : 'done',
              limit: event.limit,
              hasMore: false,
              errors: event.errors,
              progress: {
                dirsScanned: event.dirsScanned,
                entriesScanned: event.entriesScanned,
                matched: event.totalMatched,
                elapsedMs: event.elapsedMs
              }
            }
          case 'error':
            return { ...previous, status: 'error', error: event.error.message }
          default:
            return previous
        }
      })
    })
  }, [])

  useEffect(() => {
    if (!rootPath) {
      generationRef.current += 1
      setRootStatus('idle')
      setRootError(null)
      setNodes({})
      setSelection(new Set())
      setActivePath(null)
      return
    }

    let cancelled = false
    const generation = ++generationRef.current
    loadingPathsRef.current.clear()
    setRootStatus('loading')
    setRootError(null)
    setNodes({})
    setSelection(new Set())
    setActivePath(rootPath)

    window.desktop
      .listDirectory(rootPath)
      .then((listing) => {
        if (cancelled || generation !== generationRef.current) return
        if (listing.error) {
          setRootError(listing.error)
          setRootStatus('error')
          setNodes({})
          return
        }
        const entry = rootEntryFor(rootPath)
        const children = listing.entries.map((child) => child.path)
        const nextNodes: Record<string, TreeNodeState> = {
          [rootPath]: {
            entry,
            level: 0,
            children,
            status: 'loaded'
          }
        }
        for (const child of listing.entries) {
          nextNodes[child.path] = {
            entry: child,
            level: 1,
            children: null,
            status: 'idle'
          }
        }
        setNodes(nextNodes)
        setRootStatus('loaded')
        setActivePath(rootPath)
      })
      .catch((error: unknown) => {
        if (cancelled || generation !== generationRef.current) return
        setRootError(ipcError(error, rootPath))
        setRootStatus('error')
        setNodes({})
      })

    return () => {
      cancelled = true
    }
  }, [rootPath, reloadKey])

  useEffect(() => {
    if (!rootPath) return
    const searchId = activeSearchIdRef.current
    if (searchId) {
      void window.desktop.cancelSearch(searchId).catch(() => undefined)
      activeSearchIdRef.current = null
    }
    setSearchOpen(false)
    setSearchState(createSearchState())
  }, [rootPath])

  const loadDirectory = useCallback((entry: EntryInfo, level: number): void => {
    if (!entry.isDirectory || entry.isSymbolicLink) return
    if (loadingPathsRef.current.has(entry.path)) return
    loadingPathsRef.current.add(entry.path)
    const generation = generationRef.current
    setNodes((previous) => {
      const node = previous[entry.path]
      if (!node || node.status === 'loading' || node.status === 'loaded') return previous
      return {
        ...previous,
        [entry.path]: { ...node, status: 'loading' }
      }
    })

    window.desktop
      .listDirectory(entry.path)
      .then((listing) => {
        if (generation !== generationRef.current) return
        if (listing.error) {
          setNodes((previous) => {
            const node = previous[entry.path]
            if (!node) return previous
            return {
              ...previous,
              [entry.path]: {
                ...node,
                children: [],
                status: 'error',
                error: listing.error
              }
            }
          })
          return
        }
        setNodes((previous) => {
          const node = previous[entry.path]
          if (!node) return previous
          const next = { ...previous }
          next[entry.path] = {
            entry,
            level,
            children: listing.entries.map((child) => child.path),
            status: 'loaded'
          }
          for (const child of listing.entries) {
            if (!next[child.path]) {
              next[child.path] = {
                entry: child,
                level: level + 1,
                children: null,
                status: 'idle'
              }
            }
          }
          return next
        })
      })
      .catch((error: unknown) => {
        if (generation !== generationRef.current) return
        setNodes((previous) => {
          const node = previous[entry.path]
          if (!node) return previous
          return {
            ...previous,
            [entry.path]: {
              ...node,
              children: [],
              status: 'error',
              error: ipcError(error, entry.path)
            }
          }
        })
      })
      .finally(() => {
        loadingPathsRef.current.delete(entry.path)
      })
  }, [])

  const navigateTo = useCallback(
    (nextPath: string): void => {
      const trimmed = nextPath.trim()
      if (!trimmed) return
      if (trimmed === configRef.current.rootPath) {
        setReloadKey((value) => value + 1)
        return
      }
      scrollTopRef.current = 0
      updateConfig((previous) => {
        const history = previous.history.slice(0, previous.historyIndex + 1)
        if (history[history.length - 1] !== trimmed) history.push(trimmed)
        return {
          ...previous,
          rootPath: trimmed,
          // A directory that was collapsed as a child must still expand when it
          // becomes the pane root, otherwise the tree would show a single row.
          collapsedPaths: previous.collapsedPaths.filter((path) => path !== trimmed),
          history,
          historyIndex: history.length - 1,
          scrollTop: 0
        }
      })
    },
    [updateConfig]
  )

  const goBack = useCallback((): void => {
    updateConfig((previous) => {
      if (previous.historyIndex <= 0) return previous
      const index = previous.historyIndex - 1
      const nextRoot = previous.history[index] ?? previous.rootPath
      scrollTopRef.current = 0
      return {
        ...previous,
        rootPath: nextRoot,
        collapsedPaths: previous.collapsedPaths.filter((path) => path !== nextRoot),
        historyIndex: index,
        scrollTop: 0
      }
    })
  }, [updateConfig])

  const goForward = useCallback((): void => {
    updateConfig((previous) => {
      if (previous.historyIndex >= previous.history.length - 1) return previous
      const index = previous.historyIndex + 1
      const nextRoot = previous.history[index] ?? previous.rootPath
      scrollTopRef.current = 0
      return {
        ...previous,
        rootPath: nextRoot,
        collapsedPaths: previous.collapsedPaths.filter((path) => path !== nextRoot),
        historyIndex: index,
        scrollTop: 0
      }
    })
  }, [updateConfig])

  const refresh = useCallback((): void => {
    if (!rootPath) return
    loadingPathsRef.current.clear()
    setReloadKey((value) => value + 1)
  }, [rootPath])

  const chooseDirectory = useCallback((): void => {
    window.desktop
      .selectDirectory(rootPath ?? undefined)
      .then((selected) => {
        if (selected) navigateTo(selected)
      })
      .catch((error: unknown) => {
        onToast(`无法打开目录选择器：${error instanceof Error ? error.message : String(error)}`, 'error')
      })
  }, [navigateTo, onToast, rootPath])

  const applyDepth = useCallback(
    (depth: number): void => {
      const clamped = Math.max(1, Math.min(10, depth))
      updateConfig((previous) => {
        const collapsedPaths = previous.collapsedPaths.filter((path) => {
          const node = nodesRef.current[path]
          return Boolean(node && node.level >= clamped)
        })
        const expandedPaths = previous.expandedPaths.filter((path) => {
          const node = nodesRef.current[path]
          return Boolean(node && node.level < clamped)
        })
        return {
          ...previous,
          depth: clamped,
          collapsedPaths,
          expandedPaths
        }
      })
    },
    [updateConfig]
  )

  const toggleExpand = useCallback(
    (entry: EntryInfo, _level: number, expanded: boolean): void => {
      updateConfig((previous) => {
        if (expanded) {
          return {
            ...previous,
            collapsedPaths: previous.collapsedPaths.filter((path) => path !== entry.path),
            expandedPaths: mergePaths(previous.expandedPaths, [entry.path])
          }
        }
        return {
          ...previous,
          expandedPaths: previous.expandedPaths.filter((path) => path !== entry.path),
          collapsedPaths: mergePaths(previous.collapsedPaths, [entry.path])
        }
      })
    },
    [updateConfig]
  )

  const setSort = useCallback(
    (key: SortKey): void => {
      updateConfig((previous) => ({
        ...previous,
        sort: nextSortState(previous.sort, key)
      }))
    },
    [updateConfig]
  )

  const setSortState = useCallback(
    (sort: SortState): void => {
      updateConfig((previous) => ({ ...previous, sort }))
    },
    [updateConfig]
  )

  const setColumns = useCallback(
    (columns: ColumnVisibility): void => {
      updateConfig((previous) => ({ ...previous, columns }))
    },
    [updateConfig]
  )

  const setColumnWidths = useCallback(
    (columnWidths: ColumnWidths): void => {
      updateConfig((previous) => ({ ...previous, columnWidths }))
    },
    [updateConfig]
  )

  const setDisplayMode = useCallback(
    (displayMode: DisplayMode): void => {
      updateConfig((previous) => ({ ...previous, displayMode }))
    },
    [updateConfig]
  )

  const copyTargetsForEntry = useCallback(
    (entry: EntryInfo): string[] => {
      if (selection.has(entry.path) && selection.size > 0) return Array.from(selection)
      return [entry.path]
    },
    [selection]
  )

  const copySelection = useCallback(
    (mode: 'self' | 'parent'): void => {
      let paths = selection.size > 0 ? Array.from(selection) : activePath ? [activePath] : []
      if (paths.length === 0) return
      if (mode === 'parent') paths = Array.from(new Set(paths.map((path) => parentPathOf(path))))
      onCopyPaths(paths, mode === 'parent')
    },
    [activePath, onCopyPaths, selection]
  )

  const handleContextMenu = useCallback(
    (event: ReactMouseEvent, entry: EntryInfo): void => {
      setContextMenu({ x: event.clientX, y: event.clientY, entry })
    },
    []
  )

  const contextItems = useMemo<ContextMenuItem[]>(() => {
    if (!contextMenu) return []
    const entry = contextMenu.entry
    const copyPaths = copyTargetsForEntry(entry)
    const pinned = pinnedPaths.has(entry.path)
    const items: ContextMenuItem[] = []
    if (entry.isFile) {
      items.push({
        id: 'preview',
        label: '预览',
        icon: Eye,
        onSelect: () => onOpenPreview(entry.path, entry.name, id)
      })
    }
    items.push(
      {
        id: 'copy-path',
        label:
          copyPaths.length > 1 ? `复制路径（${copyPaths.length} 项）` : '复制路径',
        icon: ClipboardCopy,
        onSelect: () => onCopyPaths(copyPaths)
      },
      {
        id: 'copy-parent',
        label:
          copyPaths.length > 1
            ? `复制父目录（${new Set(copyPaths.map(parentPathOf)).size} 项）`
            : '复制父目录',
        icon: ClipboardCopy,
        onSelect: () =>
          onCopyPaths(
            Array.from(new Set(copyPaths.map((path) => parentPathOf(path)))),
            true
          )
      },
      {
        id: 'pin',
        label: pinned ? '取消 Pin' : 'Pin',
        icon: pinned ? PinOff : Pin,
        onSelect: () => onTogglePin(entry)
      },
      {
        id: 'reveal',
        label: '在系统文件管理器中显示',
        icon: ExternalLink,
        separatorBefore: true,
        onSelect: () => onReveal(entry.path)
      }
    )
    return items
  }, [
    contextMenu,
    copyTargetsForEntry,
    id,
    onCopyPaths,
    onOpenPreview,
    onReveal,
    onTogglePin,
    pinnedPaths
  ])

  const openSearch = useCallback((): void => {
    if (!rootPath) {
      onToast('请先选择工作目录', 'warning')
      return
    }
    setSearchOpen(true)
    setFilterOpen(false)
  }, [onToast, rootPath])

  const closeSearch = useCallback((): void => {
    setSearchOpen(false)
    cancelActiveSearch()
  }, [cancelActiveSearch])

  const toggleSearch = useCallback((): void => {
    if (searchOpen) {
      closeSearch()
    } else {
      openSearch()
    }
  }, [closeSearch, openSearch, searchOpen])

  const startSearch = useCallback((): void => {
    if (!rootPath) return
    const query = searchState.query.trim()
    if (!query) {
      onToast('请输入搜索关键词', 'warning')
      return
    }
    const previousId = activeSearchIdRef.current
    if (previousId) {
      void window.desktop.cancelSearch(previousId).catch(() => undefined)
    }
    const searchId = newId()
    activeSearchIdRef.current = searchId
    setSearchState((previous) => ({
      ...previous,
      status: 'starting',
      searchId,
      query,
      items: [],
      selected: new Set(),
      limit: 1000,
      hasMore: false,
      errors: 0,
      progress: EMPTY_PROGRESS,
      error: null
    }))
    window.desktop
      .startSearch({
        searchId,
        rootPath,
        query,
        includeHidden: !configRef.current.hideHidden
      })
      .then((result) => {
        if (activeSearchIdRef.current !== searchId) return
        setSearchState((previous) => ({
          ...previous,
          status: previous.status === 'starting' ? 'scanning' : previous.status,
          limit: result.limit
        }))
      })
      .catch((error: unknown) => {
        if (activeSearchIdRef.current !== searchId) return
        const message = error instanceof Error ? error.message : String(error)
        setSearchState((previous) => ({ ...previous, status: 'error', error: message }))
        onToast(`搜索失败：${message}`, 'error')
      })
  }, [onToast, rootPath, searchState.query])

  const cancelSearch = useCallback((): void => {
    const searchId = activeSearchIdRef.current
    if (!searchId) return
    setSearchState((previous) => ({ ...previous, status: 'canceling' }))
    void window.desktop.cancelSearch(searchId).catch(() => undefined)
  }, [])

  const loadMoreSearch = useCallback((): void => {
    const searchId = activeSearchIdRef.current
    if (!searchId) return
    setSearchState((previous) => ({ ...previous, status: 'scanning', hasMore: false }))
    void window.desktop.loadMoreSearch(searchId).catch((error: unknown) => {
      const message = error instanceof Error ? error.message : String(error)
      setSearchState((previous) => ({ ...previous, status: 'error', error: message }))
    })
  }, [])

  const searchSelected = searchState.selected

  const copySearchPaths = useCallback(
    (paths: string[]): void => {
      if (paths.length === 0) return
      onCopyPaths(paths)
    },
    [onCopyPaths]
  )

  const copySearchParents = useCallback(
    (items: SearchResultItem[]): void => {
      if (items.length === 0) return
      onCopyPaths(Array.from(new Set(items.map((item) => item.parentPath))), true)
    },
    [onCopyPaths]
  )

  const setSearchSelection = useCallback((next: Set<string>): void => {
    setSearchState((previous) => ({ ...previous, selected: next }))
  }, [])

  const handlePaneKeyDown = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>): void => {
      if (event.defaultPrevented) return
      const target = event.target as HTMLElement
      const inEditable =
        target.closest('input, textarea, select, [contenteditable="true"]') !== null
      if (event.altKey && event.key === 'ArrowLeft') {
        event.preventDefault()
        goBack()
        return
      }
      if (event.altKey && event.key === 'ArrowRight') {
        event.preventDefault()
        goForward()
        return
      }
      if (event.key === 'F5') {
        event.preventDefault()
        refresh()
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f' && !inEditable) {
        event.preventDefault()
        openSearch()
      }
    },
    [goBack, goForward, openSearch, refresh]
  )

  const rootNode = rootPath ? nodes[rootPath] ?? null : null
  const canGoBack = config.historyIndex > 0
  const canGoForward = config.historyIndex < config.history.length - 1

  return (
    <section
      className="pane"
      aria-label={`分栏 ${paneNumber}`}
      data-pane-id={id}
      onKeyDown={handlePaneKeyDown}
    >
      <PaneToolbar
        paneNumber={paneNumber}
        rootPath={rootPath}
        platform={platform}
        loading={rootStatus === 'loading'}
        canGoBack={canGoBack}
        canGoForward={canGoForward}
        canClose={canClose}
        depth={config.depth}
        displayMode={config.displayMode}
        hideHidden={config.hideHidden}
        includeText={config.includeText}
        excludeText={config.excludeText}
        excludeCaseSensitive={config.excludeCaseSensitive}
        filterCount={includeTerms.length + exclusionTerms.length}
        filterOpen={filterOpen}
        searchOpen={searchOpen}
        sort={config.sort}
        columns={config.columns}
        columnWidths={config.columnWidths}
        onBack={goBack}
        onForward={goForward}
        onNavigate={navigateTo}
        onChooseDirectory={chooseDirectory}
        onRefresh={refresh}
        onClose={onClose}
        onDepthChange={applyDepth}
        onDisplayModeChange={setDisplayMode}
        onToggleHidden={() =>
          updateConfig((previous) => ({ ...previous, hideHidden: !previous.hideHidden }))
        }
        onIncludeTextChange={(text) =>
          updateConfig((previous) => ({ ...previous, includeText: text }))
        }
        onExcludeTextChange={(text) =>
          updateConfig((previous) => ({ ...previous, excludeText: text }))
        }
        onExcludeCaseChange={(caseSensitive) =>
          updateConfig((previous) => ({ ...previous, excludeCaseSensitive: caseSensitive }))
        }
        onToggleFilter={() => setFilterOpen((open) => !open)}
        onToggleSearch={toggleSearch}
        onSortChange={setSortState}
        onColumnsChange={setColumns}
        onColumnWidthsChange={setColumnWidths}
        onInvalidPath={() => onToast('请输入绝对路径', 'warning')}
      />

      <div className="pane__body">
        {!rootPath ? (
          <div className="pane-empty">
            <span className="pane-empty__icon">
              <FolderOpen size={34} strokeWidth={1.4} aria-hidden="true" />
            </span>
            <h2>选择一个工作目录</h2>
            <p>以严格只读方式浏览文件树，并在应用内预览文件。</p>
            <div className="pane-empty__actions">
              <button type="button" className="button button--primary" onClick={chooseDirectory}>
                <FolderOpen size={15} strokeWidth={1.8} aria-hidden="true" />
                选择文件夹
              </button>
            </div>
            <span className="pane-empty__hint">
              也可以点击上方地址栏，或使用地址栏右侧的编辑按钮输入绝对路径。
            </span>
          </div>
        ) : rootStatus === 'loading' ? (
          <div className="pane-loading" role="status" aria-live="polite">
            <Spinner size={24} label="正在读取文件夹" />
            <p>正在读取工作目录…</p>
            <span>{rootPath}</span>
          </div>
        ) : rootStatus === 'error' ? (
          <div className="pane-error" role="alert">
            <span className="pane-error__icon">
              <AlertCircle size={32} strokeWidth={1.5} aria-hidden="true" />
            </span>
            <h2>{rootError?.message ?? '无法读取目录'}</h2>
            <p className="pane-error__path">{rootPath}</p>
            <p className="pane-error__code">错误代码：{rootError?.code ?? 'UNKNOWN'}</p>
            <div className="pane-error__actions">
              <button type="button" className="button button--primary" onClick={refresh}>
                <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
                重试
              </button>
              <button type="button" className="button button--secondary" onClick={chooseDirectory}>
                选择其他文件夹
              </button>
            </div>
          </div>
        ) : searchOpen ? (
          <SearchPanel
            rootPath={rootPath}
            state={{ ...searchState, selected: searchSelected }}
            onQueryChange={(query) =>
              setSearchState((previous) => ({ ...previous, query }))
            }
            onStart={startSearch}
            onCancel={cancelSearch}
            onLoadMore={loadMoreSearch}
            onClose={closeSearch}
            onSelectionChange={setSearchSelection}
            onCopyPaths={copySearchPaths}
            onCopyParents={copySearchParents}
          />
        ) : (
          <TreeView
            rootPath={rootPath}
            rootNode={rootNode}
            nodes={nodes}
            depth={config.depth}
            expandedPaths={expandedSet}
            collapsedPaths={collapsedSet}
            displayMode={config.displayMode}
            hideHidden={config.hideHidden}
            includeTerms={includeTerms}
            exclusionTerms={exclusionTerms}
            exclusionCaseSensitive={config.excludeCaseSensitive}
            sort={config.sort}
            columns={config.columns}
            columnWidths={config.columnWidths}
            selection={selection}
            activePath={activePath}
            pinnedPaths={pinnedPaths}
            initialScrollTop={config.scrollTop}
            onSelectionChange={(next, active) => {
              setSelection(next)
              setActivePath(active)
            }}
            onToggleExpand={toggleExpand}
            onOpenPreview={(entry) => onOpenPreview(entry.path, entry.name, id)}
            onTogglePin={onTogglePin}
            onContextMenu={handleContextMenu}
            onRequestLoad={loadDirectory}
            onSort={setSort}
            onColumnWidthsChange={setColumnWidths}
            onScrollTopChange={(scrollTop) => {
              scrollTopRef.current = scrollTop
              if (scrollSaveTimerRef.current !== null) {
                window.clearTimeout(scrollSaveTimerRef.current)
              }
              scrollSaveTimerRef.current = window.setTimeout(() => {
                scrollSaveTimerRef.current = null
                persistNow()
              }, 400)
            }}
            onCopySelection={copySelection}
            onRefresh={refresh}
            onOpenSearch={openSearch}
            onBack={goBack}
            onForward={goForward}
          />
        )}
      </div>

      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        label="文件树项目操作"
        items={contextItems}
        onClose={() => setContextMenu(null)}
      />
    </section>
  )
}
