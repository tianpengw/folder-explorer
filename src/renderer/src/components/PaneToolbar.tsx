import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CaseSensitive,
  Check,
  ChevronDown,
  Columns3,
  Eye,
  EyeOff,
  Files,
  Filter,
  FilterX,
  Folder,
  ListTree,
  RefreshCw,
  Search,
  TextCursorInput,
  X
} from 'lucide-react'
import type {
  ColumnVisibility,
  ColumnWidths,
  DisplayMode,
  SortKey,
  SortState
} from '@shared/types'
import { breadcrumbSegments, isLikelyAbsolute, pathBaseName } from '../lib/format'
import { defaultColumnWidths } from '../lib/storage'
import { IconButton } from './IconButton'
import { Popover } from './Popover'
import { SegmentedControl } from './SegmentedControl'
import { Spinner } from './Spinner'

export interface PaneToolbarProps {
  paneNumber: number
  rootPath: string | null
  platform: string
  loading: boolean
  canGoBack: boolean
  canGoForward: boolean
  canClose: boolean
  depth: number
  displayMode: DisplayMode
  hideHidden: boolean
  includeText: string
  excludeText: string
  excludeCaseSensitive: boolean
  filterCount: number
  filterOpen: boolean
  searchOpen: boolean
  sort: SortState
  columns: ColumnVisibility
  columnWidths: ColumnWidths
  onBack: () => void
  onForward: () => void
  onNavigate: (path: string) => void
  onChooseDirectory: () => void
  onRefresh: () => void
  onClose: () => void
  onDepthChange: (depth: number) => void
  onDisplayModeChange: (mode: DisplayMode) => void
  onToggleHidden: () => void
  onIncludeTextChange: (text: string) => void
  onExcludeTextChange: (text: string) => void
  onExcludeCaseChange: (caseSensitive: boolean) => void
  onToggleFilter: () => void
  onToggleSearch: () => void
  onSortChange: (sort: SortState) => void
  onColumnsChange: (columns: ColumnVisibility) => void
  onColumnWidthsChange: (widths: ColumnWidths) => void
  onInvalidPath: (path: string) => void
}

const COLUMN_TOGGLES: Array<{ key: keyof ColumnVisibility; label: string; fixed?: boolean }> = [
  { key: 'type', label: '类型' },
  { key: 'size', label: '大小' },
  { key: 'modified', label: '修改时间' },
  { key: 'flags', label: '标记' }
]

const SORT_OPTIONS: Array<{ key: SortKey; label: string }> = [
  { key: 'name', label: '名称' },
  { key: 'type', label: '类型' },
  { key: 'size', label: '大小' },
  { key: 'modified', label: '修改时间' },
  { key: 'flags', label: '标记' }
]

export function PaneToolbar({
  paneNumber,
  rootPath,
  platform,
  loading,
  canGoBack,
  canGoForward,
  canClose,
  depth,
  displayMode,
  hideHidden,
  includeText,
  excludeText,
  excludeCaseSensitive,
  filterCount,
  filterOpen,
  searchOpen,
  sort,
  columns,
  columnWidths,
  onBack,
  onForward,
  onNavigate,
  onChooseDirectory,
  onRefresh,
  onClose,
  onDepthChange,
  onDisplayModeChange,
  onToggleHidden,
  onIncludeTextChange,
  onExcludeTextChange,
  onExcludeCaseChange,
  onToggleFilter,
  onToggleSearch,
  onSortChange,
  onColumnsChange,
  onColumnWidthsChange,
  onInvalidPath
}: PaneToolbarProps): React.JSX.Element {
  const [editingAddress, setEditingAddress] = useState(false)
  const [addressValue, setAddressValue] = useState(rootPath ?? '')
  const [columnsOpen, setColumnsOpen] = useState(false)
  const addressInputRef = useRef<HTMLInputElement>(null)
  const filterInputRef = useRef<HTMLInputElement>(null)
  const columnsButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    setAddressValue(rootPath ?? '')
    setEditingAddress(false)
  }, [rootPath])

  useEffect(() => {
    if (editingAddress) {
      window.setTimeout(() => {
        addressInputRef.current?.focus()
        addressInputRef.current?.select()
      }, 0)
    }
  }, [editingAddress])

  useEffect(() => {
    if (filterOpen) {
      window.setTimeout(() => filterInputRef.current?.focus(), 0)
    }
  }, [filterOpen])

  const submitAddress = (): void => {
    const candidate = addressValue.trim()
    if (!candidate) return
    if (!isLikelyAbsolute(candidate, platform)) {
      onInvalidPath(candidate)
      return
    }
    onNavigate(candidate)
    setEditingAddress(false)
  }

  const segments = rootPath ? breadcrumbSegments(rootPath, platform) : []
  const displayedSegments =
    segments.length > 6
      ? [segments[0], ...segments.slice(-4)]
      : segments

  return (
    <header className="pane-toolbar" aria-label={`分栏 ${paneNumber} 工具条`}>
      <div className="pane-toolbar__row pane-toolbar__row--nav">
        <div className="pane-toolbar__nav-group">
          <IconButton
            label="后退（Alt+←）"
            icon={ArrowLeft}
            size="sm"
            onClick={onBack}
            disabled={!canGoBack}
          />
          <IconButton
            label="前进（Alt+→）"
            icon={ArrowRight}
            size="sm"
            onClick={onForward}
            disabled={!canGoForward}
          />
        </div>

        <div className="address-bar">
          {editingAddress ? (
            <form
              className="address-bar__form"
              onSubmit={(event) => {
                event.preventDefault()
                submitAddress()
              }}
            >
              <input
                ref={addressInputRef}
                className="address-bar__input"
                value={addressValue}
                onChange={(event) => setAddressValue(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setEditingAddress(false)
                    setAddressValue(rootPath ?? '')
                  }
                }}
                placeholder="输入绝对路径"
                spellCheck={false}
                aria-label="工作目录绝对路径"
              />
              <IconButton label="转到此路径" icon={Check} size="sm" type="submit" />
              <IconButton
                label="取消编辑地址"
                icon={X}
                size="sm"
                onClick={() => {
                  setEditingAddress(false)
                  setAddressValue(rootPath ?? '')
                }}
              />
            </form>
          ) : (
            <>
              {rootPath ? (
                <nav className="breadcrumbs" aria-label="当前路径">
                  {displayedSegments.map((segment, index) => (
                    <span key={`${segment.path}-${index}`} className="breadcrumbs__part">
                      {index === 1 && segments.length > 6 ? (
                        <span className="breadcrumbs__ellipsis" aria-hidden="true">
                          …
                        </span>
                      ) : null}
                      <button
                        type="button"
                        className={`breadcrumbs__segment${
                          index === displayedSegments.length - 1 ? ' is-current' : ''
                        }`}
                        title={segment.path}
                        onClick={() => onNavigate(segment.path)}
                      >
                        {segment.label}
                      </button>
                      {index < displayedSegments.length - 1 ? (
                        <span className="breadcrumbs__separator" aria-hidden="true">
                          /
                        </span>
                      ) : null}
                    </span>
                  ))}
                </nav>
              ) : (
                <button type="button" className="address-bar__placeholder" onClick={onChooseDirectory}>
                  选择工作目录…
                </button>
              )}
              <IconButton
                label="编辑地址"
                icon={TextCursorInput}
                size="sm"
                onClick={() => {
                  setAddressValue(rootPath ?? '')
                  setEditingAddress(true)
                }}
              />
            </>
          )}
        </div>

        <IconButton
          label="刷新（F5）"
          icon={loading ? undefined : RefreshCw}
          size="sm"
          onClick={onRefresh}
          disabled={!rootPath}
        >
          {loading ? <Spinner size={14} label="正在读取" /> : null}
        </IconButton>

        {canClose ? (
          <IconButton label="关闭此分栏" icon={X} size="sm" onClick={onClose} />
        ) : null}
      </div>

      <div className="pane-toolbar__row pane-toolbar__row--controls">
        <SegmentedControl
          label="显示模式"
          value={displayMode}
          compact
          options={[
            { value: 'folders', label: '仅文件夹', icon: Folder },
            { value: 'all', label: '文件夹和文件', icon: Files }
          ]}
          onChange={onDisplayModeChange}
        />

        <label className="depth-control" title="展开到 N 级">
          <ListTree size={15} strokeWidth={1.8} aria-hidden="true" />
          <span className="sr-only">展开级数</span>
          <select
            value={depth}
            onChange={(event) => onDepthChange(Number(event.target.value))}
            aria-label="展开到 N 级"
          >
            {Array.from({ length: 10 }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                展开 {value} 级
              </option>
            ))}
          </select>
          <ChevronDown size={13} strokeWidth={2} aria-hidden="true" className="depth-control__chevron" />
        </label>

        <IconButton
          label={hideHidden ? '显示隐藏项目（当前已隐藏）' : '隐藏隐藏项目（当前已显示）'}
          icon={hideHidden ? EyeOff : Eye}
          size="sm"
          active={!hideHidden}
          onClick={onToggleHidden}
        />

        <IconButton
          label="包含与排除筛选"
          icon={Filter}
          size="sm"
          active={filterOpen || filterCount > 0}
          onClick={onToggleFilter}
        >
          {filterCount > 0 ? (
            <span className="toolbar-badge" aria-label={`${filterCount} 个筛选关键词`}>
              {filterCount}
            </span>
          ) : null}
        </IconButton>

        <IconButton
          label="在当前目录中搜索（Ctrl+F）"
          icon={Search}
          size="sm"
          active={searchOpen}
          onClick={onToggleSearch}
        />

        <button
          ref={columnsButtonRef}
          type="button"
          className={`icon-button icon-button--sm${columnsOpen ? ' is-active' : ''}`}
          aria-label="列和排序设置"
          title="列和排序设置"
          aria-haspopup="dialog"
          aria-expanded={columnsOpen}
          onClick={() => setColumnsOpen((open) => !open)}
        >
          <Columns3 size={16} strokeWidth={1.8} aria-hidden="true" />
        </button>

        <span className="pane-toolbar__spacer" />
        <span className="pane-toolbar__pane-label">分栏 {paneNumber}</span>
      </div>

      {filterOpen ? (
        <div className="filter-row" role="group" aria-label="包含与排除筛选">
          <div className="filter-row__item">
            <Filter size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="filter-row__label">包含</span>
            <input
              ref={filterInputRef}
              className="filter-row__input"
              value={includeText}
              onChange={(event) => onIncludeTextChange(event.target.value)}
              placeholder="只过滤文件，文件夹保留用于导航；逗号分隔，多关键词 OR"
              aria-label="包含筛选关键词"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  onToggleFilter()
                }
              }}
            />
            {includeText ? (
              <IconButton
                label="清空包含筛选"
                icon={X}
                size="sm"
                onClick={() => onIncludeTextChange('')}
              />
            ) : null}
          </div>

          <div className="filter-row__item">
            <FilterX size={14} strokeWidth={1.8} aria-hidden="true" />
            <span className="filter-row__label">排除</span>
            <input
              className="filter-row__input"
              value={excludeText}
              onChange={(event) => onExcludeTextChange(event.target.value)}
              placeholder="名称或相对路径，逗号分隔，多关键词 OR"
              aria-label="排除筛选关键词"
              spellCheck={false}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault()
                  onToggleFilter()
                }
              }}
            />
            {excludeText ? (
              <IconButton
                label="清空排除筛选"
                icon={X}
                size="sm"
                onClick={() => onExcludeTextChange('')}
              />
            ) : null}
            <button
              type="button"
              className={`filter-row__case${excludeCaseSensitive ? ' is-active' : ''}`}
              title={
                excludeCaseSensitive
                  ? '区分大小写（包含与排除，已开启）'
                  : '不区分大小写（包含与排除，默认）'
              }
              aria-pressed={excludeCaseSensitive}
              onClick={() => onExcludeCaseChange(!excludeCaseSensitive)}
            >
              <CaseSensitive size={15} strokeWidth={1.8} aria-hidden="true" />
              <span className="sr-only">区分大小写</span>
            </button>
          </div>
        </div>
      ) : null}

      <Popover
        anchor={columnsButtonRef.current}
        open={columnsOpen}
        onClose={() => setColumnsOpen(false)}
        label="列和排序设置"
        className="columns-popover"
      >
        <div className="popover__title">显示列</div>
        <label className="check-row">
          <input type="checkbox" checked disabled readOnly />
          <span>名称</span>
          <span className="check-row__hint">固定</span>
        </label>
        {COLUMN_TOGGLES.map((column) => (
          <label className="check-row" key={column.key}>
            <input
              type="checkbox"
              checked={columns[column.key]}
              onChange={(event) =>
                onColumnsChange({ ...columns, [column.key]: event.target.checked })
              }
            />
            <span>{column.label}</span>
          </label>
        ))}

        <div className="popover__row">
          <button
            type="button"
            className="button button--secondary button--small"
            onClick={() => onColumnWidthsChange(defaultColumnWidths())}
          >
            重置列宽
          </button>
          <span className="popover__hint">拖动表头分隔线可调整列宽</span>
        </div>

        <div className="popover__divider" role="separator" />

        <div className="popover__title">排序</div>
        <label className="field-row">
          <span>列</span>
          <select
            className="select-control"
            value={sort.key}
            onChange={(event) =>
              onSortChange({ ...sort, key: event.target.value as SortKey })
            }
          >
            {SORT_OPTIONS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <SegmentedControl
          label="排序方向"
          value={sort.direction}
          options={[
            { value: 'asc', label: '升序' },
            { value: 'desc', label: '降序' }
          ]}
          onChange={(direction) => onSortChange({ ...sort, direction })}
        />
        <p className="popover__note">文件夹始终排在文件之前；方向只作用于同一分组内。</p>
      </Popover>
    </header>
  )
}
