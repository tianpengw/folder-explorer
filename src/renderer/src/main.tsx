import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DetachedPreview } from './DetachedPreview'
import { ErrorBoundary } from './components/ErrorBoundary'
import './styles/tokens.css'
import './styles/base.css'
import './styles/app.css'

const container = document.getElementById('root')
if (!container) throw new Error('缺少根节点')

const params = new URLSearchParams(window.location.search)
const previewPath = params.get('previewPath')
const previewMax = Number(params.get('previewMax'))
const theme = params.get('theme')

createRoot(container).render(
  <ErrorBoundary>
    {previewPath ? (
      <DetachedPreview
        path={previewPath}
        maxTextBytes={
          Number.isFinite(previewMax) && previewMax > 0 ? previewMax : 512 * 1024
        }
        theme={theme}
      />
    ) : (
      <App />
    )}
  </ErrorBoundary>
)
