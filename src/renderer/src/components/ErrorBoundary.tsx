import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Renderer boundary caught an error', error, info)
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children
    return (
      <div className="fatal-error" role="alert">
        <AlertTriangle size={32} strokeWidth={1.6} aria-hidden="true" />
        <h1>界面遇到意外错误</h1>
        <p>应用仍保持只读，不会修改任何文件。可以重新加载界面后继续。</p>
        <pre>{this.state.error.message}</pre>
        <button type="button" className="button button--primary" onClick={() => window.location.reload()}>
          <RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />
          重新加载界面
        </button>
      </div>
    )
  }
}
