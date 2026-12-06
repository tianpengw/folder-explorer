import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import {
  AlertCircle,
  AlertTriangle,
  Copy,
  FileWarning,
  PictureInPicture2,
  X
} from 'lucide-react'
import type { PreviewResult } from '@shared/types'
import { FileTypeIcon } from '../lib/fileIcons'
import { formatBytes, parentPathOf, pathBaseName } from '../lib/format'
import { IconButton } from './IconButton'
import { OfficePreviewView } from './OfficePreviewView'
import { PdfViewer } from './PdfViewer'
import { Spinner } from './Spinner'

export interface PreviewRequestState {
  requestId: string
  path: string
  name: string
  originPaneId: string
}

export interface PreviewPanelProps {
  request: PreviewRequestState | null
  maxTextBytes: number
  onClose: () => void
  onToast: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void
  /** `window` fills a detached preview window; `floating` is the in-app panel. */
  variant?: 'floating' | 'window'
  theme?: 'light' | 'dark'
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw'

interface PanelRect {
  x: number
  y: number
  width: number
  height: number
}

const MIN_WIDTH = 360
const MIN_HEIGHT = 240
const VIEWPORT_MARGIN = 8

function defaultRect(): PanelRect {
  // 16:9 default, bounded by the window; keeps video and PDF comfortable.
  const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - 120)
  const width = Math.min(1120, maxWidth)
  const idealHeight = Math.round((width * 9) / 16)
  const height = Math.min(
    Math.max(MIN_HEIGHT, idealHeight),
    Math.max(MIN_HEIGHT, window.innerHeight - 120)
  )
  return {
    x: Math.max(VIEWPORT_MARGIN, Math.round((window.innerWidth - width) / 2)),
    y: Math.max(52, Math.round((window.innerHeight - height) / 2)),
    width,
    height
  }
}

function clampRect(rect: PanelRect): PanelRect {
  const maxWidth = Math.max(MIN_WIDTH, window.innerWidth - VIEWPORT_MARGIN * 2)
  const maxHeight = Math.max(MIN_HEIGHT, window.innerHeight - VIEWPORT_MARGIN * 2)
  const width = Math.min(Math.max(MIN_WIDTH, rect.width), maxWidth)
  const height = Math.min(Math.max(MIN_HEIGHT, rect.height), maxHeight)
  const x = Math.min(
    Math.max(VIEWPORT_MARGIN, rect.x),
    Math.max(VIEWPORT_MARGIN, window.innerWidth - width - VIEWPORT_MARGIN)
  )
  const y = Math.min(
    Math.max(VIEWPORT_MARGIN, rect.y),
    Math.max(VIEWPORT_MARGIN, window.innerHeight - height - VIEWPORT_MARGIN)
  )
  return { x, y, width, height }
}

function mediaOf(result: PreviewResult | null): { token: string; url: string } | null {
  if (!result) return null
  if (result.kind === 'image' || result.kind === 'pdf' || result.kind === 'video') {
    return { token: result.media.token, url: result.media.url }
  }
  return null
}

function PreviewNotice({
  tone = 'warning',
  children
}: {
  tone?: 'warning' | 'error'
  children: ReactNode
}): React.JSX.Element {
  return (
    <div className={`notice notice--${tone}`} role="note">
      {tone === 'error' ? (
        <AlertCircle size={15} strokeWidth={1.9} aria-hidden="true" />
      ) : (
        <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
      )}
      <div>{children}</div>
    </div>
  )
}

export function PreviewPanel({
  request,
  maxTextBytes,
  onClose,
  onToast,
  variant = 'floating',
  theme = 'light'
}: PreviewPanelProps): React.JSX.Element | null {
  const [rect, setRect] = useState<PanelRect>(() => defaultRect())
  const [result, setResult] = useState<PreviewResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadFailure, setLoadFailure] = useState<string | null>(null)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const [resizing, setResizing] = useState(false)
  const panelRef = useRef<HTMLDivElement>(null)
  const tokenRef = useRef<string | null>(null)
  const wasOpenRef = useRef(false)
  const dragRef = useRef<{ startX: number; startY: number; rect: PanelRect } | null>(null)
  const resizeRef = useRef<{
    direction: ResizeDirection
    startX: number
    startY: number
    rect: PanelRect
  } | null>(null)

  const releaseCurrentMedia = useCallback((): void => {
    if (tokenRef.current) {
      void window.desktop.releaseMedia(tokenRef.current)
      tokenRef.current = null
    }
  }, [])

  useEffect(() => {
    if (request && !wasOpenRef.current) {
      setRect(defaultRect())
    }
    wasOpenRef.current = Boolean(request)
  }, [request])

  useEffect(() => {
    if (!request) return
    let cancelled = false
    releaseCurrentMedia()
    setResult(null)
    setLoadFailure(null)
    setMediaError(null)
    setLoading(true)

    window.desktop
      .openPreview({ path: request.path, maxTextBytes })
      .then((preview) => {
        if (cancelled) {
          const media = mediaOf(preview)
          if (media) void window.desktop.releaseMedia(media.token)
          return
        }
        setResult(preview)
        const media = mediaOf(preview)
        if (media) tokenRef.current = media.token
        if (preview.kind === 'unsupported') {
          onToast(preview.message, 'warning')
        } else if (preview.kind === 'error') {
          onToast(preview.error.message, 'error')
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message : String(error)
        setLoadFailure(message)
        onToast('预览失败', 'error')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })

    return () => {
      cancelled = true
      releaseCurrentMedia()
    }
  }, [request, maxTextBytes, releaseCurrentMedia, onToast])

  useEffect(() => {
    if (!request) return
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [request])

  useEffect(() => {
    if (!request) return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [request, onClose])

  useEffect(() => {
    const onResize = (): void => setRect((current) => clampRect(current))
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    if (!dragging && !resizing) return
    document.body.classList.add('is-adjusting-preview')
    const onPointerMove = (event: PointerEvent): void => {
      if (dragging && dragRef.current) {
        const start = dragRef.current
        setRect(
          clampRect({
            ...start.rect,
            x: start.rect.x + (event.clientX - start.startX),
            y: start.rect.y + (event.clientY - start.startY)
          })
        )
      }
      if (resizing && resizeRef.current) {
        const start = resizeRef.current
        const dx = event.clientX - start.startX
        const dy = event.clientY - start.startY
        let { x, y, width, height } = start.rect
        if (start.direction.includes('e')) width = start.rect.width + dx
        if (start.direction.includes('s')) height = start.rect.height + dy
        if (start.direction.includes('w')) {
          width = start.rect.width - dx
          x = start.rect.x + dx
        }
        if (start.direction.includes('n')) {
          height = start.rect.height - dy
          y = start.rect.y + dy
        }
        if (width < MIN_WIDTH) {
          if (start.direction.includes('w')) x = start.rect.x + start.rect.width - MIN_WIDTH
          width = MIN_WIDTH
        }
        if (height < MIN_HEIGHT) {
          if (start.direction.includes('n')) y = start.rect.y + start.rect.height - MIN_HEIGHT
          height = MIN_HEIGHT
        }
        setRect(clampRect({ x, y, width, height }))
      }
    }
    const stop = (): void => {
      setDragging(false)
      setResizing(false)
      dragRef.current = null
      resizeRef.current = null
      document.body.classList.remove('is-adjusting-preview')
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('is-adjusting-preview')
    }
  }, [dragging, resizing])

  if (!request) return null

  const name = request.name || pathBaseName(request.path)
  const media = mediaOf(result)
  const isWindow = variant === 'window'

  const detachPreview = (): void => {
    if (isWindow) return
    void window.desktop
      .detachPreview({
        path: request.path,
        maxTextBytes,
        theme,
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        offsetX: Math.round(rect.x),
        offsetY: Math.round(rect.y)
      })
      .then(() => onClose())
      .catch(() => onToast('无法打开独立预览窗口', 'error'))
  }

  const beginDrag = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    if ((event.target as HTMLElement).closest('button, input, select, textarea')) return
    event.preventDefault()
    dragRef.current = { startX: event.clientX, startY: event.clientY, rect }
    setDragging(true)
  }

  const beginResize =
    (direction: ResizeDirection) =>
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      resizeRef.current = {
        direction,
        startX: event.clientX,
        startY: event.clientY,
        rect
      }
      setResizing(true)
    }

  const renderBody = (): ReactNode => {
    if (loading) {
      return (
        <div className="preview-loading">
          <Spinner size={24} label="正在打开预览" />
          <p>正在读取文件…</p>
        </div>
      )
    }
    if (loadFailure) {
      return (
        <div className="preview-message preview-message--error" role="alert">
          <AlertCircle size={28} strokeWidth={1.6} aria-hidden="true" />
          <p>预览失败</p>
          <span>{loadFailure}</span>
        </div>
      )
    }
    if (!result) return null

    switch (result.kind) {
      case 'text':
        return (
          <div className="preview-text">
            <div className="preview-text__meta">
              <span>编码：{result.encoding}</span>
              <span>
                {formatBytes(result.bytesRead)}
                {result.truncated ? ` / ${formatBytes(result.totalBytes)}` : ''}
              </span>
              {result.truncated ? <span className="badge badge--warning">仅显示前 {formatBytes(result.maxBytes)}</span> : null}
            </div>
            {result.warnings.length > 0 ? (
              <PreviewNotice>
                {result.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </PreviewNotice>
            ) : null}
            <pre className="preview-text__content" tabIndex={0}>
              {result.text || '（空文件）'}
            </pre>
          </div>
        )
      case 'image':
        return (
          <div className="preview-media">
            {mediaError ? (
              <PreviewNotice tone="error">
                <p>{mediaError}</p>
              </PreviewNotice>
            ) : null}
            <div className="preview-image-wrap">
              <img
                src={result.media.url}
                alt={name}
                onError={() => setMediaError('图片无法解码或格式不受支持。')}
              />
            </div>
            <p className="preview-media__meta">{formatBytes(result.media.size)}</p>
          </div>
        )
      case 'pdf':
        return media ? (
          <PdfViewer key={media.token} url={media.url} name={name} />
        ) : null
      case 'video':
        return (
          <div className="preview-video">
            <video
              controls
              preload="metadata"
              src={result.media.url}
              onError={() =>
                setMediaError('无法播放此视频。文件编码或容器格式可能不受支持。')
              }
            >
              您的环境不支持视频播放。
            </video>
            {mediaError ? (
              <PreviewNotice tone="error">
                <p>{mediaError}</p>
              </PreviewNotice>
            ) : null}
            <p className="preview-media__meta">
              {formatBytes(result.totalBytes)} · 不在应用外打开文件
            </p>
          </div>
        )
      case 'office':
        return (
          <OfficePreviewView
            officeType={result.officeType}
            sections={result.sections}
            warnings={result.warnings}
            truncated={result.truncated}
            totalBytes={result.totalBytes}
          />
        )
      case 'unsupported':
        return (
          <div className="preview-message">
            <FileWarning size={30} strokeWidth={1.5} aria-hidden="true" />
            <p>{result.message}</p>
            {result.detail ? <span>{result.detail}</span> : null}
            <button type="button" className="button button--secondary" onClick={closeAndCopy}>
              <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
              复制路径
            </button>
          </div>
        )
      case 'error':
        return (
          <div className="preview-message preview-message--error" role="alert">
            <AlertCircle size={30} strokeWidth={1.5} aria-hidden="true" />
            <p>{result.error.message}</p>
            <span>
              错误代码：{result.error.code}
              {result.error.path ? ` · ${result.error.path}` : ''}
            </span>
          </div>
        )
      default:
        return null
    }
  }

  const closeAndCopy = (): void => {
    void window.desktop
      .copyText(request.path)
      .then(() => onToast('已复制路径', 'success'))
      .catch(() => onToast('复制路径失败', 'error'))
  }

  if (isWindow) {
    return (
      <div className="detached-preview">
        <div
          ref={panelRef}
          className="preview-panel preview-panel--window"
          role="dialog"
          aria-modal="false"
          aria-label={`文件预览：${name}`}
          tabIndex={-1}
        >
          <div className="preview-panel__titlebar">
            <span className="preview-panel__icon">
              <FileTypeIcon name={name} isDirectory={false} isSymbolicLink={false} size={18} />
            </span>
            <span className="preview-panel__titles">
              <span className="preview-panel__title" title={request.path}>
                {name}
              </span>
              <span className="preview-panel__subtitle">{parentPathOf(request.path)}</span>
            </span>
            <span className="preview-panel__drag-hint">拖动标题栏移动窗口</span>
            <IconButton label="关闭预览（Esc）" icon={X} size="sm" onClick={onClose} />
          </div>
          <div className="preview-panel__body">{renderBody()}</div>
        </div>
      </div>
    )
  }

  return (
    <div className="preview-layer" aria-hidden={!request}>
      <div
        ref={panelRef}
        className={`preview-panel${dragging ? ' is-dragging' : ''}${resizing ? ' is-resizing' : ''}`}
        style={{
          left: `${rect.x}px`,
          top: `${rect.y}px`,
          width: `${rect.width}px`,
          height: `${rect.height}px`
        }}
        role="dialog"
        aria-modal="false"
        aria-label={`文件预览：${name}`}
        tabIndex={-1}
      >
        <div className="preview-panel__titlebar" onPointerDown={beginDrag}>
          <span className="preview-panel__icon">
            <FileTypeIcon
              name={name}
              isDirectory={false}
              isSymbolicLink={false}
              size={18}
            />
          </span>
          <span className="preview-panel__titles">
            <span className="preview-panel__title" title={request.path}>
              {name}
            </span>
            <span className="preview-panel__subtitle">{parentPathOf(request.path)}</span>
          </span>
          <span className="preview-panel__drag-hint">拖动标题栏移动 · 拖动边缘调整大小</span>
          <IconButton
            label="在独立窗口中预览"
            icon={PictureInPicture2}
            size="sm"
            onClick={detachPreview}
          />
          <IconButton label="关闭预览（Esc）" icon={X} size="sm" onClick={onClose} />
        </div>

        <div className="preview-panel__body">{renderBody()}</div>

        {(['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'] as ResizeDirection[]).map((direction) => (
          <div
            key={direction}
            className={`preview-resize preview-resize--${direction}`}
            onPointerDown={beginResize(direction)}
            aria-hidden="true"
          />
        ))}
      </div>
    </div>
  )
}
