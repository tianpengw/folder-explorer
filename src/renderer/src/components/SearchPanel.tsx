import { useEffect, useRef, useState } from 'react'
import { useVirtualizer } from '@tanstack/react-virtual'
import {
  AlertCircle,
  ClipboardCopy,
  Copy,
  FolderSearch,
  Link2,
  Search,
  Square,
  X
} from 'lucide-react'
import type { SearchResultItem } from '@shared/types'
import { FileTypeIcon } from '../lib/fileIcons'
import { formatDuration } from '../lib/format'
import { ContextMenu, type ContextMenuItem } from './ContextMenu'
import { IconButton } from './IconButton'
import { Spinner } from './Spinner'

export type SearchStatus =
  | 'idle'
  | 'starting'
  | 'scanning'
  | 'canceling'
  | 'paused'
  | 'done'
  | 'canceled'
  | 'error'

export interface SearchProgress {
  dirsScanned: number
  entriesScanned: number
  matched: number
  elapsedMs: number
}

export interface SearchState {
  status: SearchStatus
  query: string
  searchId: string | null
  items: SearchResultItem[]
  selected: Set<string>
  limit: number
  hasMore: boolean
  errors: number
  progress: SearchProgress
  error: string | null
}

export interface SearchPanelProps {
  rootPath: string
  state: SearchState
  onQueryChange: (query: string) => void
  onStart: () => void
  onCancel: () => void
  onLoadMore: () => void
  onClose: () => void
  onSelectionChange: (selection: Set<string>) => void
  onCopyPaths: (paths: string[]) => void
  onCopyParents: (items: SearchResultItem[]) => void
}

const ROW_HEIGHT = 34

export function SearchPanel({
  rootPath,
  state,
  onQueryChange,
  onStart,
  onCancel,
  onLoadMore,
  onClose,
  onSelectionChange,
  onCopyPaths,
  onCopyParents
}: SearchPanelProps): React.JSX.Element {
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(-1)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    item: SearchResultItem
  } | null>(null)

  useEffect(() => {
    window.setTimeout(() => inputRef.current?.focus(), 0)
  }, [])

  useEffect(() => {
    setActiveIndex((current) => {
      if (state.items.length === 0) return -1
      return Math.min(current < 0 ? 0 : current, state.items.length - 1)
    })
  }, [state.items.length])

  const virtualizer = useVirtualizer({
    count: state.items.length,
    getScrollElement: () => listRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
    getItemKey: (index) => state.items[index]?.path ?? index
  })

  const selectedItems = state.items.filter((item) => state.selected.has(item.path))
  const scanning =
    state.status === 'scanning' ||
    state.status === 'starting' ||
    state.status === 'canceling'

  const contextItems: ContextMenuItem[] = contextMenu
    ? [
        {
          id: 'copy-path',
          label: `复制绝对路径${state.selected.size > 1 ? `（${state.selected.size} 项）` : ''}`,
          icon: Copy,
          onSelect: () => {
            const paths =
              state.selected.size > 0 ? Array.from(state.selected) : [contextMenu.item.path]
            onCopyPaths(paths)
          }
        },
        {
          id: 'copy-parent',
          label: '复制父目录绝对路径',
          icon: ClipboardCopy,
          onSelect: () => {
            const items = selectedItems.length > 0 ? selectedItems : [contextMenu.item]
            onCopyParents(items)
          }
        }
      ]
    : []

  const toggleSelection = (item: SearchResultItem, additive: boolean): void => {
    if (additive) {
      const next = new Set(state.selected)
      if (next.has(item.path)) next.delete(item.path)
      else next.add(item.path)
      onSelectionChange(next)
    } else {
      const next = new Set<string>()
      if (!state.selected.has(item.path) || state.selected.size !== 1) next.add(item.path)
      onSelectionChange(next)
    }
  }

  const statusText = (): string => {
    const progress = state.progress
    if (state.status === 'starting') return '正在启动搜索…'
    if (state.status === 'scanning') {
      return `搜索中… 已找到 ${progress.matched.toLocaleString('zh-CN')} 项 · 已扫描 ${progress.dirsScanned.toLocaleString('zh-CN')} 个目录 · ${formatDuration(progress.elapsedMs)}`
    }
    if (state.status === 'canceling') return '正在取消搜索…'
    if (state.status === 'paused') {
      return `已找到 ${progress.matched.toLocaleString('zh-CN')} 项，达到当前批次上限${
        state.errors > 0 ? ` · ${state.errors.toLocaleString('zh-CN')} 个目录无法读取` : ''
      }`
    }
    if (state.status === 'done') {
      return `搜索完成，共 ${progress.matched.toLocaleString('zh-CN')} 项 · ${formatDuration(progress.elapsedMs)}${
        state.errors > 0 ? ` · ${state.errors.toLocaleString('zh-CN')} 个目录无法读取` : ''
      }`
    }
    if (state.status === 'canceled') {
      return `搜索已取消，保留 ${state.items.length.toLocaleString('zh-CN')} 项结果${
        state.errors > 0 ? ` · ${state.errors.toLocaleString('zh-CN')} 个目录无法读取` : ''
      }`
    }
    if (state.status === 'error') return state.error ?? '搜索失败'
    return '输入名称关键词后开始搜索'
  }

  return (
    <section className="search-panel" aria-label="当前目录名称搜索">
      <div className="search-panel__bar">
        <Search size={16} strokeWidth={1.8} aria-hidden="true" />
        <input
          ref={inputRef}
          className="search-panel__input"
          value={state.query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              onStart()
            } else if (event.key === 'Escape') {
              event.preventDefault()
              onCancel()
              onClose()
            }
          }}
          placeholder="按名称搜索当前工作目录及子目录"
          aria-label="搜索关键词（仅名称）"
          spellCheck={false}
        />
        {state.query ? (
          <IconButton
            label="清空搜索关键词"
            icon={X}
            size="sm"
            onClick={() => onQueryChange('')}
          />
        ) : null}
        {scanning ? (
          <button type="button" className="button button--secondary" onClick={onCancel}>
            <Square size={13} strokeWidth={1.8} aria-hidden="true" />
            取消
          </button>
        ) : (
          <button
            type="button"
            className="button button--primary"
            onClick={onStart}
            disabled={!state.query.trim()}
          >
            <Search size={14} strokeWidth={1.9} aria-hidden="true" />
            搜索
          </button>
        )}
        <IconButton label="关闭搜索" icon={X} size="sm" onClick={onClose} />
      </div>

      <div className="search-panel__meta">
        <span className="search-panel__scope" title={rootPath}>
          范围：{rootPath}
        </span>
        <span className="search-panel__separator" aria-hidden="true">
          ·
        </span>
        <span>仅匹配名称，不读取内容，不跟随符号链接目录</span>
      </div>

      <div
        className={`search-panel__status${state.status === 'error' ? ' is-error' : ''}`}
        role="status"
        aria-live="polite"
      >
        {scanning ? <Spinner size={13} /> : null}
        {state.status === 'error' ? (
          <AlertCircle size={14} strokeWidth={1.9} aria-hidden="true" />
        ) : null}
        <span>{statusText()}</span>
        {state.status === 'paused' ? (
          <button type="button" className="button button--secondary button--small" onClick={onLoadMore}>
            继续加载
          </button>
        ) : null}
      </div>

      {state.items.length > 0 ? (
        <>
          <div className="search-panel__results-bar">
            <span className="search-panel__count">
              {state.items.length.toLocaleString('zh-CN')} 项结果
              {state.selected.size > 0
                ? ` · 已选 ${state.selected.size.toLocaleString('zh-CN')} 项`
                : ''}
            </span>
            <div className="search-panel__actions">
              <button
                type="button"
                className="button button--secondary button--small"
                disabled={selectedItems.length === 0}
                onClick={() => onCopyPaths(selectedItems.map((item) => item.path))}
              >
                <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
                复制路径
              </button>
              <button
                type="button"
                className="button button--secondary button--small"
                disabled={selectedItems.length === 0}
                onClick={() => onCopyParents(selectedItems)}
              >
                <ClipboardCopy size={13} strokeWidth={1.8} aria-hidden="true" />
                复制父目录
              </button>
            </div>
          </div>

          <div
            className="search-panel__list"
            ref={listRef}
            role="listbox"
            aria-multiselectable="true"
            aria-label="搜索结果"
            aria-activedescendant={
              activeIndex >= 0 && activeIndex < state.items.length
                ? `search-result-${activeIndex}`
                : undefined
            }
            tabIndex={0}
            onKeyDown={(event) => {
              if ((event.target as HTMLElement).closest('input, button')) return
              if (state.items.length === 0) return
              const current = activeIndex >= 0 ? activeIndex : 0
              if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault()
                const next =
                  event.key === 'ArrowDown'
                    ? Math.min(state.items.length - 1, current + 1)
                    : Math.max(0, current - 1)
                setActiveIndex(next)
                virtualizer.scrollToIndex(next, { align: 'auto' })
                return
              }
              if (event.key === 'Home' || event.key === 'End') {
                event.preventDefault()
                const next = event.key === 'Home' ? 0 : state.items.length - 1
                setActiveIndex(next)
                virtualizer.scrollToIndex(next, { align: 'auto' })
                return
              }
              if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                event.preventDefault()
                onSelectionChange(new Set(state.items.map((item) => item.path)))
                return
              }
              if (event.key === ' ') {
                event.preventDefault()
                const item = state.items[current]
                if (item) toggleSelection(item, true)
              }
            }}
          >
            <div
              className="search-panel__canvas"
              style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}
            >
              {virtualizer.getVirtualItems().map((virtualItem) => {
                const item = state.items[virtualItem.index]
                if (!item) return null
                const selected = state.selected.has(item.path)
                const active = activeIndex === virtualItem.index
                return (
                  <div
                    key={item.path}
                    id={`search-result-${virtualItem.index}`}
                    className={`search-result${selected ? ' is-selected' : ''}${
                      active ? ' is-active' : ''
                    }`}
                    role="option"
                    aria-selected={selected}
                    style={{ transform: `translateY(${virtualItem.start}px)` }}
                    onClick={(event) => {
                      setActiveIndex(virtualItem.index)
                      toggleSelection(item, event.ctrlKey || event.metaKey)
                      listRef.current?.focus({ preventScroll: true })
                    }}
                    onContextMenu={(event) => {
                      event.preventDefault()
                      if (!state.selected.has(item.path)) {
                        onSelectionChange(new Set([item.path]))
                      }
                      setContextMenu({ x: event.clientX, y: event.clientY, item })
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => toggleSelection(item, true)}
                      onClick={(event) => event.stopPropagation()}
                      aria-label={`选择 ${item.name}`}
                    />
                    <FileTypeIcon
                      name={item.name}
                      isDirectory={item.isDirectory}
                      isSymbolicLink={item.isSymbolicLink}
                      size={16}
                    />
                    <span className="search-result__name" title={item.path}>
                      {item.name}
                    </span>
                    {item.isSymbolicLink ? (
                      <span className="badge badge--muted" title="符号链接">
                        <Link2 size={11} strokeWidth={1.8} aria-hidden="true" />
                        链接
                      </span>
                    ) : null}
                    <span className="search-result__path" title={item.parentPath}>
                      {item.parentPath}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      ) : (
        <div className="search-panel__empty search-panel__empty--full">
          {state.status === 'idle' ? (
            <>
              <FolderSearch size={30} strokeWidth={1.5} aria-hidden="true" />
              <p>在当前目录中搜索名称</p>
              <span>由应用递归遍历文件系统，不调用 Windows Search、Everything 或系统索引。</span>
            </>
          ) : state.status === 'error' ? (
            <>
              <AlertCircle size={30} strokeWidth={1.5} aria-hidden="true" />
              <p>搜索失败</p>
              <span>{state.error}</span>
            </>
          ) : scanning ? (
            <>
              <Spinner size={26} label="正在搜索" />
              <p>正在搜索…</p>
              <span>{statusText()}</span>
            </>
          ) : (
            <>
              <FolderSearch size={30} strokeWidth={1.5} aria-hidden="true" />
              <p>没有匹配项</p>
              <span>没有文件或文件夹的名称包含该关键词。</span>
            </>
          )}
        </div>
      )}

      <ContextMenu
        open={Boolean(contextMenu)}
        x={contextMenu?.x ?? 0}
        y={contextMenu?.y ?? 0}
        label="搜索结果操作"
        items={contextItems}
        onClose={() => setContextMenu(null)}
      />
    </section>
  )
}
