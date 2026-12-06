import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  RefreshCw,
  Trash2
} from 'lucide-react'
import type { PathStatus, PinItem } from '@shared/types'
import { FileTypeIcon } from '../lib/fileIcons'
import { formatRelative } from '../lib/format'
import { IconButton } from './IconButton'
import { Spinner } from './Spinner'

export interface PinSidebarProps {
  pins: readonly PinItem[]
  statuses: Readonly<Record<string, PathStatus | undefined>>
  collapsed: boolean
  validating: boolean
  onToggleCollapsed: () => void
  onCopy: (pin: PinItem) => void
  onRemove: (id: string) => void
  onMove: (id: string, direction: -1 | 1) => void
  onValidate: () => void
}

export function PinSidebar({
  pins,
  statuses,
  collapsed,
  validating,
  onToggleCollapsed,
  onCopy,
  onRemove,
  onMove,
  onValidate
}: PinSidebarProps): React.JSX.Element {
  if (collapsed) {
    return (
      <aside className="pin-sidebar pin-sidebar--collapsed" aria-label="全局 Pin 栏（已折叠）">
        <div className="pin-sidebar__rail">
          <IconButton
            label="展开 Pin 栏"
            icon={PanelLeftOpen}
            size="sm"
            onClick={onToggleCollapsed}
          />
          <span className="pin-sidebar__rail-icon" aria-hidden="true">
            <Pin size={16} strokeWidth={1.8} />
          </span>
          <span className="pin-sidebar__rail-count" aria-label={`${pins.length} 个 Pin`}>
            {pins.length}
          </span>
        </div>
      </aside>
    )
  }

  return (
    <aside className="pin-sidebar" aria-label="全局 Pin 栏">
      <header className="pin-sidebar__header">
        <div className="pin-sidebar__title-group">
          <span className="pin-sidebar__title-icon" aria-hidden="true">
            <Pin size={16} strokeWidth={1.9} />
          </span>
          <h2 className="pin-sidebar__title">Pin</h2>
          <span className="pin-sidebar__count">{pins.length}</span>
        </div>
        <IconButton label="折叠 Pin 栏" icon={PanelLeftClose} size="sm" onClick={onToggleCollapsed} />
      </header>

      <p className="pin-sidebar__hint">全局 Pin · 点击条目本身无动作 · 仅提供复制路径</p>

      {pins.length === 0 ? (
        <div className="pin-sidebar__empty">
          <Pin size={24} strokeWidth={1.5} aria-hidden="true" />
          <p>暂无 Pin</p>
          <span>在任意分栏的树条目上点击 Pin 按钮添加。</span>
        </div>
      ) : (
        <ul className="pin-list">
          {pins.map((pin, index) => {
            const status = statuses[pin.path]
            const invalid = status ? !status.exists : false
            return (
              <li className={`pin-item${invalid ? ' is-invalid' : ''}`} key={pin.id}>
                <div className="pin-item__main" title={pin.path}>
                  <span className="pin-item__icon" aria-hidden="true">
                    <FileTypeIcon
                      name={pin.displayName}
                      isDirectory={pin.isDirectory}
                      isSymbolicLink={pin.kind === 'symlink'}
                      size={16}
                    />
                  </span>
                  <span className="pin-item__text">
                    <span className="pin-item__name">{pin.displayName}</span>
                    <span className="pin-item__meta">
                      {pin.isDirectory ? '文件夹' : '文件'} · {formatRelative(pin.addedAt)}
                    </span>
                  </span>
                  {invalid ? (
                    <span className="badge badge--danger" title={status?.error?.message}>
                      <AlertTriangle size={11} strokeWidth={1.8} aria-hidden="true" />
                      失效
                    </span>
                  ) : null}
                  <IconButton
                    label={`复制绝对路径：${pin.displayName}`}
                    icon={Copy}
                    size="sm"
                    className="pin-item__copy"
                    onClick={() => onCopy(pin)}
                  />
                </div>

                <div className="pin-item__actions">
                  <div className="pin-item__reorder">
                    <IconButton
                      label={`上移 ${pin.displayName}`}
                      icon={ArrowUp}
                      size="sm"
                      disabled={index === 0}
                      onClick={() => onMove(pin.id, -1)}
                    />
                    <IconButton
                      label={`下移 ${pin.displayName}`}
                      icon={ArrowDown}
                      size="sm"
                      disabled={index === pins.length - 1}
                      onClick={() => onMove(pin.id, 1)}
                    />
                  </div>
                  <IconButton
                    label={`移除 Pin：${pin.displayName}`}
                    icon={Trash2}
                    size="sm"
                    tone="danger"
                    onClick={() => onRemove(pin.id)}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <footer className="pin-sidebar__footer">
        <button
          type="button"
          className="button button--secondary button--small pin-sidebar__validate"
          onClick={onValidate}
          disabled={validating || pins.length === 0}
        >
          {validating ? (
            <Spinner size={13} />
          ) : (
            <RefreshCw size={13} strokeWidth={1.8} aria-hidden="true" />
          )}
          检查失效路径
        </button>
        <span className="pin-sidebar__footer-note">失效路径仍可复制或移除</span>
      </footer>
    </aside>
  )
}
