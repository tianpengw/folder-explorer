import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'

export interface ToastItem {
  id: string
  message: string
  tone: 'info' | 'success' | 'warning' | 'error'
}

const ICONS = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle
} as const

export function ToastHost({
  toasts,
  onDismiss
}: {
  toasts: readonly ToastItem[]
  onDismiss: (id: string) => void
}): React.JSX.Element {
  return (
    <div className="toast-host" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => {
        const Icon = ICONS[toast.tone]
        return (
          <div key={toast.id} className={`toast toast--${toast.tone}`} role="status">
            <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
            <span className="toast__message">{toast.message}</span>
            <button
              type="button"
              className="toast__close"
              aria-label="关闭提示"
              onClick={() => onDismiss(toast.id)}
            >
              <X size={13} strokeWidth={2} aria-hidden="true" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
