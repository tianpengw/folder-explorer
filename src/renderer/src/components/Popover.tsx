import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export interface PopoverProps {
  anchor: HTMLElement | null
  open: boolean
  onClose: () => void
  label: string
  align?: 'start' | 'end'
  children: ReactNode
  className?: string
}

interface Position {
  top: number
  left?: number
  right?: number
}

export function Popover({
  anchor,
  open,
  onClose,
  label,
  align = 'end',
  children,
  className = ''
}: PopoverProps): React.JSX.Element | null {
  const panelRef = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<Position>({ top: 0, right: 0 })

  useLayoutEffect(() => {
    if (!open || !anchor) return
    const update = (): void => {
      const rect = anchor.getBoundingClientRect()
      const maxHeight = 420
      const top = Math.min(
        Math.max(8, rect.bottom + 6),
        Math.max(8, window.innerHeight - maxHeight - 8)
      )
      if (align === 'start') {
        setPosition({ top, left: Math.max(8, Math.min(rect.left, window.innerWidth - 260)) })
      } else {
        setPosition({ top, right: Math.max(8, window.innerWidth - rect.right) })
      }
    }
    update()
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [open, anchor, align])

  useEffect(() => {
    if (!open) return
    const focusTimer = window.setTimeout(() => {
      const focusable = panelRef.current?.querySelector<HTMLElement>(
        'button:not(:disabled), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
      )
      focusable?.focus()
    }, 0)

    const onPointerDown = (event: PointerEvent): void => {
      const target = event.target as Node | null
      if (!target) return
      if (panelRef.current?.contains(target)) return
      if (anchor?.contains(target)) return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
        anchor?.focus()
      }
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(focusTimer)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open, onClose, anchor])

  if (!open) return null

  return createPortal(
    <div
      ref={panelRef}
      className={`popover ${className}`.trim()}
      style={{
        top: position.top,
        left: position.left,
        right: position.right
      }}
      role="dialog"
      aria-label={label}
    >
      {children}
    </div>,
    document.body
  )
}
