import { useEffect } from 'react'
import { PreviewPanel } from './components/PreviewPanel'
import { pathBaseName } from './lib/format'

export interface DetachedPreviewProps {
  path: string
  maxTextBytes: number
  theme: string | null
}

/**
 * Renderer entry used by the detached preview window. It reuses the floating
 * panel's body renderer, but fills the whole window and relies on the frameless
 * window (drag region on the titlebar) so it can be moved outside the main app.
 */
export function DetachedPreview({
  path,
  maxTextBytes,
  theme
}: DetachedPreviewProps): React.JSX.Element {
  const dark =
    theme === 'dark' ||
    (theme !== 'light' &&
      Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches))

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])

  return (
    <PreviewPanel
      request={{
        requestId: 'detached',
        path,
        name: pathBaseName(path),
        originPaneId: 'detached'
      }}
      maxTextBytes={maxTextBytes}
      onClose={() => window.close()}
      onToast={() => undefined}
      variant="window"
      theme={dark ? 'dark' : 'light'}
    />
  )
}
