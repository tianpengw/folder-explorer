import type { LucideIcon } from 'lucide-react'

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: LucideIcon
}

export interface SegmentedControlProps<T extends string> {
  label: string
  value: T
  options: readonly SegmentOption<T>[]
  onChange: (value: T) => void
  compact?: boolean
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  compact = false
}: SegmentedControlProps<T>): React.JSX.Element {
  return (
    <div
      className={`segmented${compact ? ' segmented--compact' : ''}`}
      role="group"
      aria-label={label}
    >
      {options.map((option) => {
        const Icon = option.icon
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            className={`segmented__option${active ? ' is-active' : ''}`}
            aria-pressed={active}
            title={option.label}
            onClick={() => onChange(option.value)}
          >
            {Icon ? <Icon size={14} strokeWidth={1.8} aria-hidden="true" /> : null}
            {compact ? <span className="sr-only">{option.label}</span> : <span>{option.label}</span>}
          </button>
        )
      })}
    </div>
  )
}
