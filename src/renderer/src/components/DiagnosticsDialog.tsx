import { useEffect, useState } from 'react'
import { AlertCircle, AlertTriangle, Bug, ClipboardCopy, Info, RefreshCw } from 'lucide-react'
import type { LogEntry } from '@shared/types'
import { Modal } from './Modal'
import { Spinner } from './Spinner'

export interface DiagnosticsDialogProps {
  open: boolean
  onClose: () => void
  onCopyText: (text: string) => void
}

const LEVEL_ICONS = {
  info: Info,
  warn: AlertTriangle,
  error: AlertCircle
} as const

export function DiagnosticsDialog({
  open,
  onClose,
  onCopyText
}: DiagnosticsDialogProps): React.JSX.Element {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const refresh = (): void => {
    setLoading(true)
    setError(null)
    window.desktop
      .getLogs()
      .then((entries) => setLogs(entries))
      .catch((loadError: unknown) =>
        setError(loadError instanceof Error ? loadError.message : String(loadError))
      )
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    if (open) refresh()
  }, [open])

  const copyLogs = (): void => {
    if (logs.length === 0) return
    const text = logs
      .map(
        (entry) =>
          `${new Date(entry.time).toISOString()} [${entry.level}] [${entry.scope}] ${entry.message}`
      )
      .join('\n')
    onCopyText(text)
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="诊断日志"
      className="diagnostics-modal"
      footer={
        <>
          <button type="button" className="button button--secondary" onClick={refresh} disabled={loading}>
            {loading ? <Spinner size={13} /> : <RefreshCw size={14} strokeWidth={1.8} aria-hidden="true" />}
            刷新
          </button>
          <button
            type="button"
            className="button button--secondary"
            onClick={copyLogs}
            disabled={logs.length === 0}
          >
            <ClipboardCopy size={14} strokeWidth={1.8} aria-hidden="true" />
            复制日志
          </button>
          <button type="button" className="button button--primary" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <p className="diagnostics-note">
        <Bug size={14} strokeWidth={1.8} aria-hidden="true" />
        日志只保存在主进程内存中，重启后清空，不会写入磁盘。
      </p>

      {error ? (
        <div className="notice notice--error" role="alert">
          <AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" />
          <p>{error}</p>
        </div>
      ) : null}

      <div className="diagnostics-list">
        {loading && logs.length === 0 ? (
          <div className="diagnostics-empty">
            <Spinner size={18} label="正在读取日志" />
            正在读取日志…
          </div>
        ) : logs.length === 0 ? (
          <div className="diagnostics-empty">暂无日志。</div>
        ) : (
          logs.map((entry) => {
            const Icon = LEVEL_ICONS[entry.level]
            return (
              <div className={`log-entry log-entry--${entry.level}`} key={entry.id}>
                <span className="log-entry__time">
                  {new Date(entry.time).toLocaleTimeString('zh-CN', { hour12: false })}
                </span>
                <span className="log-entry__level">
                  <Icon size={12} strokeWidth={1.9} aria-hidden="true" />
                  {entry.level}
                </span>
                <span className="log-entry__scope">{entry.scope}</span>
                <span className="log-entry__message">{entry.message}</span>
              </div>
            )
          })
        )}
      </div>
    </Modal>
  )
}
