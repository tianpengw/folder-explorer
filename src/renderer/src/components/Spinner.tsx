import { Loader2 } from 'lucide-react'

export function Spinner({
  size = 16,
  label
}: {
  size?: number
  label?: string
}): React.JSX.Element {
  return (
    <span className="spinner" role={label ? 'status' : undefined} aria-label={label}>
      <Loader2 size={size} strokeWidth={1.8} className="spinner__icon" aria-hidden="true" />
      {label ? <span className="sr-only">{label}</span> : null}
    </span>
  )
}
