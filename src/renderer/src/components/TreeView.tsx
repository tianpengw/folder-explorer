import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FilterX,
  FolderOpen,
  Link2,
  Pin,
  PinOff,
  RefreshCw
} from 'lucide-react'
import type {
  ColumnVisibility,
  ColumnWidths,
  DisplayMode,
  EntryInfo,
  SortKey,
  SortState
} from '@shared/types'
import { FileTypeIcon } from '../lib/fileIcons'
import { formatBytes, formatModified, pathBaseName } from '../lib/format'
import { isEntryVisible, sortEntries } from '../lib/filters'
import type { TreeNodeState, TreeRow } from '../types/pane'
import { IconButton } from './IconButton'
import { Spinner } from './Spinner'

export interface TreeViewProps {
  rootPath: string
  rootNode: TreeNodeState | null
  nodes: Record<string, TreeNodeState>
  depth: number
  expandedPaths: ReadonlySet<string>
  collapsedPaths: ReadonlySet<string>
  displayMode: DisplayMode
  hideHidden: boolean
  includeTerms: readonly string[]
  exclusionTerms: readonly string[]
  exclusionCaseSensitive: boolean
  sort: SortState
  columns: ColumnVisibility
  columnWidths: ColumnWidths
  selection: ReadonlySet<string>
  activePath: string | null
  pinnedPaths: ReadonlySet<string>
  initialScrollTop: number
  onSelectionChange: (selection: Set<string>, activePath: string | null) => void
  onToggleExpand: (entry: EntryInfo, level: number, expanded: boolean) => void
  onOpenPreview: (entry: EntryInfo) => void
  onTogglePin: (entry: EntryInfo) => void
  onContextMenu: (event: ReactMouseEvent, entry: EntryInfo) => void
  onRequestLoad: (entry: EntryInfo, level: number) => void
  onSort: (key: SortKey) => void
  onColumnWidthsChange: (widths: ColumnWidths) => void
  onScrollTopChange: (scrollTop: number) => void
  onCopySelection: (mode: 'self' | 'parent') => void
  onRefresh: () => void
  onOpenSearch: () => void
  onBack: () => void
  onForward: () => void
}

function isExpandedFor(
  entry: EntryInfo,
  level: number,
  depth: number,
  expandedPaths: ReadonlySet<string>,
  collapsedPaths: ReadonlySet<string>
): boolean {
  if (!entry.isDirectory || entry.isSymbolicLink) return false
  if (collapsedPaths.has(entry.path)) return false
  return expandedPaths.has(entry.path) || level < depth
}

function SortHeader({
  sortKey,
  current,
  label,
  className = '',
  onSort,
  onResizeStart,
  resizing = false
}: {
  sortKey: SortKey
  current: SortState
  label: string
  className?: string
  onSort: (key: SortKey) => void
  onResizeStart?: (event: ReactPointerEvent<HTMLSpanElement>) => void
  resizing?: boolean
}): React.JSX.Element {
  const active = current.key === sortKey
  return (
    <button
      type="button"
      className={`tree__column-header ${className}${resizing ? ' is-resizing' : ''}`.trim()}
      aria-sort={active ? (current.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
      onClick={() => onSort(sortKey)}
      title={`按${label}排序`}
    >
      <span>{label}</span>
      {active ? (
        current.direction === 'asc' ? (
          <ArrowUp size={12} strokeWidth={2} aria-hidden="true" />
        ) : (
          <ArrowDown size={12} strokeWidth={2} aria-hidden="true" />
        )
      ) : null}
      {onResizeStart ? (
        <span
          className="tree__column-resizer"
          role="separator"
          aria-orientation="vertical"
          aria-label={`调整${label}列宽`}
          title={`拖动调整${label}列宽`}
          onPointerDown={onResizeStart}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        />
      ) : null}
    </button>
  )
}

export function TreeView({
  rootPath,
  rootNode,
  nodes,
  depth,
  expandedPaths,
  collapsedPaths,
  displayMode,
  hideHidden,
  includeTerms,
  exclusionTerms,
  exclusionCaseSensitive,
  sort,
  columns,
  columnWidths,
  selection,
  activePath,
  pinnedPaths,
  initialScrollTop,
  onSelectionChange,
  onToggleExpand,
  onOpenPreview,
  onTogglePin,
  onContextMenu,
  onRequestLoad,
  onSort,
  onColumnWidthsChange,
  onScrollTopChange,
  onCopySelection,
  onRefresh,
  onOpenSearch,
  onBack,
  onForward
}: TreeViewProps): React.JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  const treeRef = useRef<HTMLDivElement>(null)
  const anchorPathRef = useRef<string | null>(null)
  const restoredRootRef = useRef<string | null>(null)
  const scrollRafRef = useRef<number | null>(null)

  const visibilityOptions = useMemo(
    () => ({
      displayMode,
      hideHidden,
      includeTerms,
      exclusionTerms,
      exclusionCaseSensitive,
      rootPath
    }),
    [displayMode, hideHidden, includeTerms, exclusionTerms, exclusionCaseSensitive, rootPath]
  )

  const rows = useMemo<TreeRow[]>(() => {
    const result: TreeRow[] = []
    const root = nodes[rootPath]
    if (!root) return result

    const walk = (path: string, level: number): void => {
      const node = nodes[path]
      if (!node) return
      result.push({ entry: node.entry, level })
      if (
        !node.entry.isDirectory ||
        !isExpandedFor(node.entry, level, depth, expandedPaths, collapsedPaths) ||
        !node.children
      ) {
        return
      }
      const visible = node.children
        .map((childPath) => nodes[childPath])
        .filter((child): child is TreeNodeState => Boolean(child))
        .filter((child) => isEntryVisible(child.entry, visibilityOptions))
        .map((child) => child.entry)
      const sorted = sortEntries(visible, sort)
      for (const child of sorted) walk(child.path, level + 1)
    }

    walk(rootPath, 0)
    return result
  }, [
    nodes,
    rootPath,
    depth,
    expandedPaths,
    collapsedPaths,
    sort,
    visibilityOptions
  ])

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 28,
    overscan: 16,
    getItemKey: (index) => rows[index]?.entry.path ?? index
  })

  const virtualItems = virtualizer.getVirtualItems()
  const activeIndex = rows.findIndex((row) => row.entry.path === activePath)

  const gridTemplate = useMemo(() => {
    const parts: string[] = []
    parts.push(columnWidths.name === null ? 'minmax(200px, 1fr)' : `${columnWidths.name}px`)
    if (columns.type) parts.push(`${columnWidths.type}px`)
    if (columns.size) parts.push(`${columnWidths.size}px`)
    if (columns.modified) parts.push(`${columnWidths.modified}px`)
    if (columns.flags) parts.push(`${columnWidths.flags}px`)
    // A fixed name column leaves unused space on the right; absorb it so the
    // remaining columns keep their exact pixel widths.
    if (columnWidths.name !== null) parts.push('minmax(0, 1fr)')
    return parts.join(' ')
  }, [columns, columnWidths])

  const minWidth = useMemo(() => {
    return (
      (columnWidths.name ?? 200) +
      (columns.type ? columnWidths.type : 0) +
      (columns.size ? columnWidths.size : 0) +
      (columns.modified ? columnWidths.modified : 0) +
      (columns.flags ? columnWidths.flags : 0)
    )
  }, [columns, columnWidths])

  const columnWidthsRef = useRef(columnWidths)
  columnWidthsRef.current = columnWidths
  const [resizingColumn, setResizingColumn] = useState<string | null>(null)
  const columnResizeRef = useRef<{
    key: keyof ColumnWidths
    startX: number
    startWidth: number
  } | null>(null)

  const beginColumnResize =
    (key: keyof ColumnWidths) =>
    (event: ReactPointerEvent<HTMLSpanElement>): void => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      const cell = event.currentTarget.parentElement
      const startWidth =
        key === 'name'
          ? (columnWidthsRef.current.name ?? cell?.getBoundingClientRect().width ?? 240)
          : columnWidthsRef.current[key]
      columnResizeRef.current = { key, startX: event.clientX, startWidth }
      setResizingColumn(key)
    }

  useEffect(() => {
    if (!resizingColumn) return
    document.body.classList.add('is-resizing-columns')
    const onPointerMove = (event: PointerEvent): void => {
      const drag = columnResizeRef.current
      if (!drag) return
      const min = drag.key === 'name' ? 140 : drag.key === 'modified' ? 80 : 56
      const max = drag.key === 'name' ? 900 : 400
      const next = Math.min(
        max,
        Math.max(min, Math.round(drag.startWidth + event.clientX - drag.startX))
      )
      onColumnWidthsChange({ ...columnWidthsRef.current, [drag.key]: next })
    }
    const stop = (): void => {
      columnResizeRef.current = null
      setResizingColumn(null)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('is-resizing-columns')
    }
  }, [resizingColumn, onColumnWidthsChange])

  const rootExpanded = rootNode
    ? isExpandedFor(rootNode.entry, 0, depth, expandedPaths, collapsedPaths)
    : false
  const rootChildrenCount = rootNode?.children?.length ?? 0
  const filterActive =
    hideHidden ||
    displayMode === 'folders' ||
    includeTerms.length > 0 ||
    exclusionTerms.length > 0
  const showEmpty =
    Boolean(rootNode && rootNode.status === 'loaded' && rootExpanded) &&
    (rootChildrenCount === 0 || rows.length <= 1)

  useEffect(() => {
    if (!rootNode || rows.length === 0) return
    if (restoredRootRef.current === rootPath) return
    const element = scrollRef.current
    if (!element) return
    const frame = window.requestAnimationFrame(() => {
      element.scrollTop = Math.max(0, initialScrollTop)
      restoredRootRef.current = rootPath
    })
    return () => window.cancelAnimationFrame(frame)
  }, [rootPath, rootNode, rows.length, initialScrollTop])

  useEffect(() => {
    for (const item of virtualItems) {
      const row = rows[item.index]
      if (!row?.entry.isDirectory) continue
      if (!isExpandedFor(row.entry, row.level, depth, expandedPaths, collapsedPaths)) continue
      const node = nodes[row.entry.path]
      if (!node || node.status === 'idle') {
        onRequestLoad(row.entry, row.level)
      }
    }
  }, [
    virtualItems,
    rows,
    nodes,
    depth,
    expandedPaths,
    collapsedPaths,
    onRequestLoad
  ])

  const selectRow = (index: number, extend: boolean): void => {
    const row = rows[index]
    if (!row) return
    let next: Set<string>
    if (extend && anchorPathRef.current) {
      const anchorIndex = rows.findIndex((candidate) => candidate.entry.path === anchorPathRef.current)
      const start = Math.min(anchorIndex < 0 ? index : anchorIndex, index)
      const end = Math.max(anchorIndex < 0 ? index : anchorIndex, index)
      next = new Set(rows.slice(start, end + 1).map((candidate) => candidate.entry.path))
    } else {
      next = new Set([row.entry.path])
      anchorPathRef.current = row.entry.path
    }
    onSelectionChange(next, row.entry.path)
    virtualizer.scrollToIndex(index, { align: 'auto' })
  }

  const moveActive = (nextIndex: number, extend: boolean): void => {
    if (rows.length === 0) return
    const clamped = Math.max(0, Math.min(rows.length - 1, nextIndex))
    selectRow(clamped, extend)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const target = event.target as HTMLElement
    if (target.closest('button, input, select, textarea, [contenteditable="true"]')) return

    if (event.altKey && event.key === 'ArrowLeft') {
      event.preventDefault()
      onBack()
      return
    }
    if (event.altKey && event.key === 'ArrowRight') {
      event.preventDefault()
      onForward()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
      event.preventDefault()
      onOpenSearch()
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
      event.preventDefault()
      onSelectionChange(new Set(rows.map((row) => row.entry.path)), activePath)
      return
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'c') {
      event.preventDefault()
      onCopySelection(event.shiftKey ? 'parent' : 'self')
      return
    }
    if (event.key === 'F5') {
      event.preventDefault()
      onRefresh()
      return
    }
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      const row = rows[activeIndex >= 0 ? activeIndex : 0]
      if (row) {
        const rect = treeRef.current?.getBoundingClientRect()
        onContextMenu(
          {
            preventDefault: () => undefined,
            clientX: (rect?.left ?? 0) + 80,
            clientY: (rect?.top ?? 0) + 60
          } as ReactMouseEvent,
          row.entry
        )
      }
      return
    }

    const currentIndex = activeIndex >= 0 ? activeIndex : 0
    const current = rows[currentIndex]
    if (!current) return

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault()
        moveActive(currentIndex + 1, event.shiftKey)
        break
      case 'ArrowUp':
        event.preventDefault()
        moveActive(currentIndex - 1, event.shiftKey)
        break
      case 'Home':
        event.preventDefault()
        moveActive(0, event.shiftKey)
        break
      case 'End':
        event.preventDefault()
        moveActive(rows.length - 1, event.shiftKey)
        break
      case 'ArrowRight': {
        event.preventDefault()
        const expanded = isExpandedFor(
          current.entry,
          current.level,
          depth,
          expandedPaths,
          collapsedPaths
        )
        if (current.entry.isDirectory && !expanded) {
          onToggleExpand(current.entry, current.level, true)
        } else if (expanded) {
          const node = nodes[current.entry.path]
          if (node?.children && node.children.length > 0) {
            moveActive(currentIndex + 1, false)
          }
        }
        break
      }
      case 'ArrowLeft': {
        event.preventDefault()
        const expanded = isExpandedFor(
          current.entry,
          current.level,
          depth,
          expandedPaths,
          collapsedPaths
        )
        if (current.entry.isDirectory && expanded) {
          onToggleExpand(current.entry, current.level, false)
        } else {
          const parentIndex = rows.findIndex((row) => row.entry.path === current.entry.parentPath)
          if (parentIndex >= 0) moveActive(parentIndex, false)
        }
        break
      }
      case 'Enter':
        event.preventDefault()
        if (current.entry.isDirectory) {
          onToggleExpand(current.entry, current.level, !isExpandedFor(
            current.entry,
            current.level,
            depth,
            expandedPaths,
            collapsedPaths
          ))
        } else if (current.entry.isFile) {
          onOpenPreview(current.entry)
        }
        break
      case ' ':
        event.preventDefault()
        if (selection.has(current.entry.path)) {
          const next = new Set(selection)
          next.delete(current.entry.path)
          onSelectionChange(next, current.entry.path)
        } else {
          const next = new Set(selection)
          next.add(current.entry.path)
          onSelectionChange(next, current.entry.path)
        }
        break
      case 'p':
      case 'P':
        if (!event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault()
          onTogglePin(current.entry)
        }
        break
      default:
        break
    }
  }

  const handleRowClick = (
    event: ReactMouseEvent,
    row: TreeRow,
    index: number
  ): void => {
    if ((event.target as HTMLElement).closest('button')) return
    if (event.shiftKey && anchorPathRef.current) {
      const anchorIndex = rows.findIndex((candidate) => candidate.entry.path === anchorPathRef.current)
      const start = Math.min(anchorIndex < 0 ? index : anchorIndex, index)
      const end = Math.max(anchorIndex < 0 ? index : anchorIndex, index)
      onSelectionChange(
        new Set(rows.slice(start, end + 1).map((candidate) => candidate.entry.path)),
        row.entry.path
      )
    } else if (event.ctrlKey || event.metaKey) {
      const next = new Set(selection)
      if (next.has(row.entry.path)) next.delete(row.entry.path)
      else next.add(row.entry.path)
      onSelectionChange(next, row.entry.path)
      anchorPathRef.current = row.entry.path
    } else {
      onSelectionChange(new Set([row.entry.path]), row.entry.path)
      anchorPathRef.current = row.entry.path
    }
    treeRef.current?.focus({ preventScroll: true })
  }

  const handleRowDoubleClick = (row: TreeRow): void => {
    if (row.entry.isDirectory) {
      onToggleExpand(
        row.entry,
        row.level,
        !isExpandedFor(row.entry, row.level, depth, expandedPaths, collapsedPaths)
      )
    } else if (row.entry.isFile) {
      onOpenPreview(row.entry)
    }
  }

  const columnStyle = {
    '--tree-template': gridTemplate,
    '--tree-min-width': `${minWidth}px`
  } as React.CSSProperties

  return (
    <div className="tree" style={columnStyle}>
      <div className="tree__hscroll">
        <div className="tree__inner">
          <div className="tree__header" role="row">
            <SortHeader
              sortKey="name"
              current={sort}
              label="名称"
              className="tree__column-header--name"
              onSort={onSort}
              onResizeStart={beginColumnResize('name')}
              resizing={resizingColumn === 'name'}
            />
            {columns.type ? (
              <SortHeader
                sortKey="type"
                current={sort}
                label="类型"
                onSort={onSort}
                onResizeStart={beginColumnResize('type')}
                resizing={resizingColumn === 'type'}
              />
            ) : null}
            {columns.size ? (
              <SortHeader
                sortKey="size"
                current={sort}
                label="大小"
                onSort={onSort}
                onResizeStart={beginColumnResize('size')}
                resizing={resizingColumn === 'size'}
              />
            ) : null}
            {columns.modified ? (
              <SortHeader
                sortKey="modified"
                current={sort}
                label="修改时间"
                onSort={onSort}
                onResizeStart={beginColumnResize('modified')}
                resizing={resizingColumn === 'modified'}
              />
            ) : null}
            {columns.flags ? (
              <SortHeader
                sortKey="flags"
                current={sort}
                label="标记"
                onSort={onSort}
                onResizeStart={beginColumnResize('flags')}
                resizing={resizingColumn === 'flags'}
              />
            ) : null}
            {columnWidths.name !== null ? (
              <div className="tree__column-header tree__column-header--filler" aria-hidden="true" />
            ) : null}
          </div>

          <div
            className="tree__body"
            role="tree"
            aria-label={`文件树：${pathBaseName(rootPath)}`}
            aria-multiselectable="true"
            aria-activedescendant={
              activeIndex >= 0 && activeIndex < rows.length ? `tree-row-${activeIndex}` : undefined
            }
            tabIndex={0}
            ref={(element) => {
              scrollRef.current = element
              treeRef.current = element
            }}
            onKeyDown={handleKeyDown}
            onScroll={(event) => {
              const scrollTop = event.currentTarget.scrollTop
              if (scrollRafRef.current !== null) return
              scrollRafRef.current = window.requestAnimationFrame(() => {
                scrollRafRef.current = null
                onScrollTopChange(scrollTop)
              })
            }}
          >
            <div
              className="tree__canvas"
              style={{
                height: `${virtualizer.getTotalSize()}px`,
                position: 'relative'
              }}
            >
              {virtualItems.map((virtualItem) => {
                const row = rows[virtualItem.index]
                if (!row) return null
                const node = nodes[row.entry.path]
                const expanded = isExpandedFor(
                  row.entry,
                  row.level,
                  depth,
                  expandedPaths,
                  collapsedPaths
                )
                const selected = selection.has(row.entry.path)
                const active = activePath === row.entry.path
                const pinned = pinnedPaths.has(row.entry.path)
                const loading = node?.status === 'loading'
                const hasError = Boolean(node?.error ?? row.entry.error)
                const errorMessage = node?.error?.message ?? row.entry.error?.message

                return (
                  <div
                    key={row.entry.path}
                    id={`tree-row-${virtualItem.index}`}
                    className={`tree__row${selected ? ' is-selected' : ''}${
                      active ? ' is-active' : ''
                    }${hasError ? ' is-error' : ''}`}
                    role="treeitem"
                    aria-level={row.level + 1}
                    aria-selected={selected}
                    aria-expanded={row.entry.isDirectory ? expanded : undefined}
                    style={{ transform: `translateY(${virtualItem.start}px)` }}
                    onClick={(event) => handleRowClick(event, row, virtualItem.index)}
                    onDoubleClick={() => handleRowDoubleClick(row)}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      if (!selection.has(row.entry.path)) {
                        onSelectionChange(new Set([row.entry.path]), row.entry.path)
                      }
                      onContextMenu(event, row.entry)
                    }}
                  >
                    <div
                      className="tree__name-cell"
                      style={{ paddingLeft: `${8 + row.level * 16}px` }}
                    >
                      {row.entry.isDirectory && !row.entry.isSymbolicLink ? (
                        <button
                          type="button"
                          className="tree__chevron"
                          tabIndex={-1}
                          aria-label={expanded ? '折叠文件夹' : '展开文件夹'}
                          onClick={(event) => {
                            event.stopPropagation()
                            onToggleExpand(row.entry, row.level, !expanded)
                          }}
                        >
                          {expanded ? (
                            <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
                          ) : (
                            <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                          )}
                        </button>
                      ) : (
                        <span className="tree__chevron-spacer" aria-hidden="true" />
                      )}

                      <span className={`tree__entry-icon${row.entry.isDirectory ? ' is-folder' : ''}`}>
                        <FileTypeIcon
                          name={row.entry.name}
                          isDirectory={row.entry.isDirectory}
                          isSymbolicLink={row.entry.isSymbolicLink}
                          expanded={expanded}
                          size={16}
                        />
                      </span>

                      <span className="tree__entry-name" title={row.entry.path}>
                        {row.entry.name}
                      </span>
                      {loading ? <Spinner size={12} /> : null}
                      {hasError ? (
                        <span className="tree__error-text" title={errorMessage}>
                          错误
                        </span>
                      ) : null}

                      <span className="tree__row-actions" onClick={(event) => event.stopPropagation()}>
                        {row.entry.isFile ? (
                          <IconButton
                            label={`预览 ${row.entry.name}`}
                            icon={Eye}
                            size="sm"
                            className="tree__row-action"
                            tabIndex={-1}
                            onClick={() => onOpenPreview(row.entry)}
                          />
                        ) : null}
                        <IconButton
                          label={pinned ? `取消 Pin ${row.entry.name}` : `Pin ${row.entry.name}`}
                          icon={pinned ? PinOff : Pin}
                          size="sm"
                          active={pinned}
                          className="tree__row-action"
                          tabIndex={-1}
                          onClick={() => onTogglePin(row.entry)}
                        />
                      </span>
                    </div>

                    {columns.type ? (
                      <div className="tree__cell tree__cell--muted" title={row.entry.typeLabel}>
                        {row.entry.typeLabel}
                      </div>
                    ) : null}
                    {columns.size ? (
                      <div className="tree__cell tree__cell--numeric">
                        {row.entry.isDirectory ? '—' : formatBytes(row.entry.size)}
                      </div>
                    ) : null}
                    {columns.modified ? (
                      <div className="tree__cell tree__cell--muted">
                        {formatModified(row.entry.modifiedMs)}
                      </div>
                    ) : null}
                    {columns.flags ? (
                      <div className="tree__cell tree__flags">
                        {row.entry.hidden ? (
                          <span className="tree__flag" title="隐藏项目" aria-label="隐藏项目">
                            <EyeOff size={13} strokeWidth={1.8} aria-hidden="true" />
                          </span>
                        ) : null}
                        {row.entry.isSymbolicLink ? (
                          <span className="tree__flag" title="符号链接" aria-label="符号链接">
                            <Link2 size={13} strokeWidth={1.8} aria-hidden="true" />
                          </span>
                        ) : null}
                        {hasError ? (
                          <span
                            className="tree__flag tree__flag--error"
                            title={errorMessage ?? '读取错误'}
                          >
                            <AlertCircle size={13} strokeWidth={1.9} aria-hidden="true" />
                            <span>错误</span>
                          </span>
                        ) : null}
                        {!row.entry.hidden &&
                        !row.entry.isSymbolicLink &&
                        !hasError ? (
                          <span className="tree__flag-empty">—</span>
                        ) : null}
                      </div>
                    ) : null}
                    {columnWidths.name !== null ? (
                      <div className="tree__cell tree__cell--filler" aria-hidden="true" />
                    ) : null}
                  </div>
                )
              })}
            </div>

            {showEmpty ? (
              <div className="tree__empty">
                {filterActive ? (
                  <FilterX size={26} strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <FolderOpen size={26} strokeWidth={1.5} aria-hidden="true" />
                )}
                <p>{filterActive ? '没有符合当前显示条件的项目' : '此文件夹为空'}</p>
                <span>
                  {filterActive
                    ? '可以调整显示模式、隐藏项目或排除筛选。'
                    : '这里暂时没有文件或子文件夹。'}
                </span>
                <button type="button" className="button button--secondary" onClick={onRefresh}>
                  <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />
                  刷新
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
