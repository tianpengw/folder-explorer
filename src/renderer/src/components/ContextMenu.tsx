import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { LucideIcon } from 'lucide-react'

export interface ContextMenuItem {
  id: string
  label: string
  icon?: LucideIcon
  disabled?: boolean
  danger?: boolean
  separatorBefore?: boolean
  onSelect: () => void
}

export interface ContextMenuProps {
  open: boolean
  x: number
  y: number
  label: string
  items: readonly ContextMenuItem[]
  onClose: () => void
}

export function ContextMenu({
  open,
  x,
  y,
  label,
  items,
  onClose
}: ContextMenuProps): React.JSX.Element | null {
  const menuRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ left: x, top: y })

  useLayoutEffect(() => {
    if (!open) return
    const rect = menuRef.current?.getBoundingClientRect()
    const width = rect?.width ?? 220
    const height = rect?.height ?? items.length * 30 + 12
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - width - 8)),
      top: Math.max(8, Math.min(y, window.innerHeight - height - 8))
    })
  }, [open, x, y, items.length])

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => {
      const first = menuRef.current?.querySelector<HTMLButtonElement>(
        'button:not(:disabled)'
      )
      first?.focus()
    }, 0)

    const onPointerDown = (event: PointerEvent): void => {
      if (!menuRef.current?.contains(event.target as Node)) onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        return
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
      const buttons = Array.from(
        menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []
      )
      if (buttons.length === 0) return
      event.preventDefault()
      const currentIndex = buttons.indexOf(document.activeElement as HTMLButtonElement)
      let nextIndex = 0
      if (event.key === 'End') nextIndex = buttons.length - 1
      else if (event.key === 'ArrowDown') nextIndex = (currentIndex + 1) % buttons.length
      else if (event.key === 'ArrowUp') {
        nextIndex = currentIndex <= 0 ? buttons.length - 1 : currentIndex - 1
      }
      buttons[Math.max(0, nextIndex)]?.focus()
    }
    const onWindowChange = (): void => onClose()

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('resize', onWindowChange)
    window.addEventListener('scroll', onWindowChange, true)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('resize', onWindowChange)
      window.removeEventListener('scroll', onWindowChange, true)
    }
  }, [open, onClose])

  if (!open) return null

  return createPortal(
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label={label}
      style={{ left: position.left, top: position.top }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => {
        const Icon = item.icon
        return (
          <div key={item.id}>
            {item.separatorBefore ? <div className="context-menu__separator" role="separator" /> : null}
            <button
              type="button"
              role="menuitem"
              className={`context-menu__item${item.danger ? ' is-danger' : ''}`}
              disabled={item.disabled}
              onClick={() => {
                onClose()
                item.onSelect()
              }}
            >
              {Icon ? <Icon size={14} strokeWidth={1.8} aria-hidden="true" /> : <span className="context-menu__spacer" />}
              <span>{item.label}</span>
            </button>
          </div>
        )
      })}
    </div>,
    document.body
  )
}
