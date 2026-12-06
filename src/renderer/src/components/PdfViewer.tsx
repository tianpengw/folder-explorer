import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  ChevronLeft,
  ChevronRight,
  Maximize2,
  ZoomIn,
  ZoomOut
} from 'lucide-react'
import { IconButton } from './IconButton'
import { Spinner } from './Spinner'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export interface PdfViewerProps {
  url: string
  name: string
}

export function PdfViewer({ url, name }: PdfViewerProps): React.JSX.Element {
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null)
  const [numPages, setNumPages] = useState(0)
  const [page, setPage] = useState(1)
  const [pageText, setPageText] = useState('1')
  const [scale, setScale] = useState(1)
  const [loading, setLoading] = useState(true)
  const [rendering, setRendering] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setDocument(null)
    setNumPages(0)
    setPage(1)
    setPageText('1')
    setScale(1)

    const task = pdfjsLib.getDocument({
      url,
      disableFontFace: false,
      useSystemFonts: true
    })
    task.promise
      .then((loaded) => {
        if (cancelled) return
        setDocument(loaded)
        setNumPages(loaded.numPages)
        setLoading(false)
      })
      .catch((loadError: unknown) => {
        if (cancelled) return
        const message = loadError instanceof Error ? loadError.message : String(loadError)
        setError(`PDF 无法预览：${message}`)
        setLoading(false)
      })

    return () => {
      cancelled = true
      void task.destroy()
    }
  }, [url])

  useEffect(() => {
    setPageText(String(page))
  }, [page])

  useEffect(() => {
    if (!document) return
    let cancelled = false
    let renderTask: { promise: Promise<void>; cancel: () => void } | null = null
    setRendering(true)
    setError(null)

    document
      .getPage(page)
      .then((pdfPage) => {
        if (cancelled) return
        const canvas = canvasRef.current
        if (!canvas) return
        const context = canvas.getContext('2d')
        if (!context) {
          setError('无法创建 PDF 画布')
          setRendering(false)
          return
        }
        const viewport = pdfPage.getViewport({ scale })
        const outputScale = window.devicePixelRatio || 1
        canvas.width = Math.max(1, Math.floor(viewport.width * outputScale))
        canvas.height = Math.max(1, Math.floor(viewport.height * outputScale))
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        context.clearRect(0, 0, canvas.width, canvas.height)

        const task = pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined
        })
        renderTask = task as unknown as { promise: Promise<void>; cancel: () => void }
        return task.promise
      })
      .then(() => {
        if (!cancelled) setRendering(false)
      })
      .catch((renderError: unknown) => {
        if (cancelled) return
        const message = renderError instanceof Error ? renderError.message : String(renderError)
        if (/cancel/i.test(message)) return
        setError(`PDF 页面渲染失败：${message}`)
        setRendering(false)
      })

    return () => {
      cancelled = true
      renderTask?.cancel()
    }
  }, [document, page, scale])

  const goToPage = (next: number): void => {
    if (!numPages) return
    setPage(Math.max(1, Math.min(numPages, next)))
  }

  const fitWidth = (): void => {
    if (!document || !viewportRef.current) return
    document.getPage(page).then((pdfPage) => {
      const base = pdfPage.getViewport({ scale: 1 })
      const available = Math.max(280, viewportRef.current?.clientWidth ?? 600) - 40
      setScale(Math.max(0.25, Math.min(4, available / base.width)))
    })
  }

  if (loading) {
    return (
      <div className="preview-loading">
        <Spinner size={24} label="正在加载 PDF" />
        <p>正在加载 PDF…</p>
      </div>
    )
  }

  if (!document && error) {
    return (
      <div className="preview-message preview-message--error" role="alert">
        <p>{error}</p>
        <span>PDF 文件可能已损坏、加密或包含不支持的压缩方式。</span>
      </div>
    )
  }

  return (
    <div className="pdf-viewer" aria-label={`PDF 预览：${name}`}>
      <div className="pdf-viewer__toolbar" role="toolbar" aria-label="PDF 翻页与缩放">
        <IconButton
          label="上一页"
          icon={ChevronLeft}
          size="sm"
          disabled={page <= 1}
          onClick={() => goToPage(page - 1)}
        />
        <div className="pdf-viewer__page">
          <input
            className="pdf-viewer__page-input"
            value={pageText}
            inputMode="numeric"
            aria-label="页码"
            onChange={(event) => setPageText(event.target.value.replace(/[^\d]/g, ''))}
            onBlur={() => {
              const value = Number.parseInt(pageText, 10)
              goToPage(Number.isFinite(value) ? value : page)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                const value = Number.parseInt(pageText, 10)
                goToPage(Number.isFinite(value) ? value : page)
                event.currentTarget.blur()
              }
            }}
          />
          <span>/ {numPages}</span>
        </div>
        <IconButton
          label="下一页"
          icon={ChevronRight}
          size="sm"
          disabled={page >= numPages}
          onClick={() => goToPage(page + 1)}
        />
        <span className="pdf-viewer__divider" aria-hidden="true" />
        <IconButton
          label="缩小"
          icon={ZoomOut}
          size="sm"
          disabled={scale <= 0.3}
          onClick={() => setScale((value) => Math.max(0.25, value - 0.15))}
        />
        <span className="pdf-viewer__zoom" aria-live="polite">
          {Math.round(scale * 100)}%
        </span>
        <IconButton
          label="放大"
          icon={ZoomIn}
          size="sm"
          disabled={scale >= 4}
          onClick={() => setScale((value) => Math.min(4, value + 0.15))}
        />
        <IconButton label="适合宽度" icon={Maximize2} size="sm" onClick={fitWidth} />
        {rendering ? <Spinner size={13} /> : null}
      </div>

      {error ? (
        <div className="preview-message preview-message--error" role="alert">
          <p>{error}</p>
        </div>
      ) : null}

      <div className="pdf-viewer__viewport" ref={viewportRef}>
        <canvas ref={canvasRef} className="pdf-viewer__canvas" aria-label={`PDF 第 ${page} 页`} />
      </div>
    </div>
  )
}
