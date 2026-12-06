import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'

export interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  icon?: LucideIcon
  size?: 'sm' | 'md'
  active?: boolean
  tone?: 'default' | 'danger'
  children?: ReactNode
}

export function IconButton({
  label,
  icon: Icon,
  size = 'md',
  active,
  tone = 'default',
  className = '',
  children,
  ...rest
}: IconButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={`icon-button icon-button--${size}${active ? ' is-active' : ''}${
        tone === 'danger' ? ' is-danger' : ''
      } ${className}`.trim()}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      {...rest}
    >
      {Icon ? <Icon size={size === 'sm' ? 14 : 16} strokeWidth={1.8} aria-hidden="true" /> : null}
      {children}
    </button>
  )
}
