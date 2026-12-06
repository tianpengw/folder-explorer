import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  AppInfo,
  EntryInfo,
  PaneLayout,
  PathStatus,
  PinItem,
  ThemePreference
} from '@shared/types'
import { Pane } from './components/Pane'
import { PaneArea } from './components/PaneArea'
import { PinSidebar } from './components/PinSidebar'
import { LayoutBar } from './components/LayoutBar'
import { TopBar } from './components/TopBar'
import { PreviewPanel, type PreviewRequestState } from './components/PreviewPanel'
import { SettingsDialog } from './components/SettingsDialog'
import { DiagnosticsDialog } from './components/DiagnosticsDialog'
import { ToastHost, type ToastItem } from './components/ToastHost'
import { formatRelative } from './lib/format'
import {
  newId,
  loadWorkspace,
  removePaneConfig,
  saveWorkspace
} from './lib/storage'

const MAX_PANES = 4

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() =>
    window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)').matches : false
  )
  useEffect(() => {
    if (!window.matchMedia) return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent): void => setDark(event.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])
  return dark
}

export function App(): React.JSX.Element {
  const [workspace, setWorkspace] = useState(() => loadWorkspace())
  const workspaceRef = useRef(workspace)
  workspaceRef.current = workspace

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [previewRequest, setPreviewRequest] = useState<PreviewRequestState | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const toastTimersRef = useRef<Map<string, number>>(new Map())
  const [pinStatuses, setPinStatuses] = useState<Record<string, PathStatus | undefined>>({})
  const [validatingPins, setValidatingPins] = useState(false)
  const systemDark = useSystemDark()

  const resolvedTheme = workspace.theme === 'system' ? (systemDark ? 'dark' : 'light') : workspace.theme

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    document.documentElement.style.colorScheme = resolvedTheme
  }, [resolvedTheme])

  useEffect(() => {
    // Mirrors the preference onto the native frame (dark title bar on Windows)
    // and Chromium's native controls such as the depth <select> popup.
    void window.desktop.setThemeSource(workspace.theme).catch(() => undefined)
  }, [workspace.theme])

  useEffect(() => {
    const timer = window.setTimeout(() => saveWorkspace(workspace), 220)
    return () => window.clearTimeout(timer)
  }, [workspace])

  useEffect(() => {
    window.desktop
      .getAppInfo()
      .then((info) => setAppInfo(info))
      .catch(() => setAppInfo(null))
  }, [])

  useEffect(() => {
    return () => {
      for (const timer of toastTimersRef.current.values()) window.clearTimeout(timer)
      toastTimersRef.current.clear()
    }
  }, [])

  const dismissToast = useCallback((id: string): void => {
    const timer = toastTimersRef.current.get(id)
    if (timer !== undefined) window.clearTimeout(timer)
    toastTimersRef.current.delete(id)
    setToasts((previous) => previous.filter((toast) => toast.id !== id))
  }, [])

  const onToast = useCallback(
    (message: string, tone: 'info' | 'success' | 'warning' | 'error' = 'info'): void => {
      const id = newId()
      setToasts((previous) => [...previous.slice(-3), { id, message, tone }])
      const timer = window.setTimeout(() => dismissToast(id), 4200)
      toastTimersRef.current.set(id, timer)
    },
    [dismissToast]
  )

  const copyPaths = useCallback(
    (paths: string[], parent = false): void => {
      const unique = Array.from(new Set(paths.filter(Boolean)))
      if (unique.length === 0) return
      window.desktop
        .copyText(unique.join('\n'))
        .then(() =>
          onToast(
            `已复制 ${unique.length} 个${parent ? '父目录' : '绝对路径'}`,
            'success'
          )
        )
        .catch((error: unknown) =>
          onToast(
            `复制失败：${error instanceof Error ? error.message : String(error)}`,
            'error'
          )
        )
    },
    [onToast]
  )

  const copyText = useCallback(
    (text: string): void => {
      window.desktop
        .copyText(text)
        .then(() => onToast('已复制到剪贴板', 'success'))
        .catch((error: unknown) =>
          onToast(
            `复制失败：${error instanceof Error ? error.message : String(error)}`,
            'error'
          )
        )
    },
    [onToast]
  )

  const revealPath = useCallback(
    (path: string): void => {
      window.desktop
        .revealInFileManager(path)
        .then((result) => {
          if (!result.ok) {
            onToast(result.error?.message ?? '无法在系统文件管理器中显示', 'error')
          }
        })
        .catch((error: unknown) =>
          onToast(
            `无法在系统文件管理器中显示：${
              error instanceof Error ? error.message : String(error)
            }`,
            'error'
          )
        )
    },
    [onToast]
  )

  const validatePins = useCallback((): void => {
    const pins = workspaceRef.current.pins
    if (pins.length === 0) {
      setPinStatuses({})
      return
    }
    setValidatingPins(true)
    window.desktop
      .getPathStatuses(pins.map((pin) => pin.path))
      .then((statuses) => {
        const next: Record<string, PathStatus | undefined> = {}
        for (const status of statuses) next[status.path] = status
        setPinStatuses(next)
      })
      .catch((error: unknown) =>
        onToast(
          `检查 Pin 路径失败：${error instanceof Error ? error.message : String(error)}`,
          'warning'
        )
      )
      .finally(() => setValidatingPins(false))
  }, [onToast])

  const pinSignature = workspace.pins.map((pin) => pin.path).join('\u0000')
  useEffect(() => {
    validatePins()
  }, [pinSignature, validatePins])

  const openPreview = useCallback(
    (path: string, name: string, originPaneId: string): void => {
      setPreviewRequest({ requestId: newId(), path, name, originPaneId })
    },
    []
  )

  const closePreview = useCallback((): void => setPreviewRequest(null), [])

  const togglePin = useCallback(
    (entry: EntryInfo): void => {
      const exists = workspaceRef.current.pins.some((pin) => pin.path === entry.path)
      setWorkspace((previous) => {
        if (previous.pins.some((pin) => pin.path === entry.path)) {
          return { ...previous, pins: previous.pins.filter((pin) => pin.path !== entry.path) }
        }
        const addedAt = Date.now()
        const pin: PinItem = {
          id: newId(),
          path: entry.path,
          kind: entry.kind,
          displayName: entry.name,
          isDirectory: entry.isDirectory,
          addedAt,
          addedAtLabel: formatRelative(addedAt)
        }
        return { ...previous, pins: [...previous.pins, pin] }
      })
      onToast(exists ? '已取消 Pin' : '已加入全局 Pin', exists ? 'info' : 'success')
    },
    [onToast]
  )

  const removePin = useCallback(
    (id: string): void => {
      setWorkspace((previous) => ({
        ...previous,
        pins: previous.pins.filter((pin) => pin.id !== id)
      }))
      onToast('已移除 Pin', 'info')
    },
    [onToast]
  )

  const movePin = useCallback((id: string, direction: -1 | 1): void => {
    setWorkspace((previous) => {
      const index = previous.pins.findIndex((pin) => pin.id === id)
      const target = index + direction
      if (index < 0 || target < 0 || target >= previous.pins.length) return previous
      const pins = previous.pins.slice()
      const [item] = pins.splice(index, 1)
      pins.splice(target, 0, item)
      return { ...previous, pins }
    })
  }, [])

  const copyPin = useCallback(
    (pin: PinItem): void => {
      copyPaths([pin.path])
    },
    [copyPaths]
  )

  const addPane = useCallback((): void => {
    setWorkspace((previous) => {
      if (previous.paneIds.length >= MAX_PANES) return previous
      const id = newId()
      const count = previous.paneIds.length + 1
      const newWidth = 100 / count
      const scale = (100 - newWidth) / 100
      const widths = previous.paneWidths.map((width) => width * scale)
      return {
        ...previous,
        paneIds: [...previous.paneIds, id],
        paneWidths: [...widths, newWidth]
      }
    })
  }, [])

  const closePane = useCallback(
    (id: string): void => {
      setWorkspace((previous) => {
        if (previous.paneIds.length <= 1) return previous
        const index = previous.paneIds.indexOf(id)
        if (index < 0) return previous
        const paneIds = previous.paneIds.filter((paneId) => paneId !== id)
        const rawWidths = previous.paneWidths.filter((_, widthIndex) => widthIndex !== index)
        const total = rawWidths.reduce((sum, width) => sum + width, 0)
        const paneWidths =
          total > 0
            ? rawWidths.map((width) => (width / total) * 100)
            : paneIds.map(() => 100 / paneIds.length)
        return { ...previous, paneIds, paneWidths }
      })
      removePaneConfig(id)
      // Let React run the pane's unmount persistence first, then remove the
      // orphaned key once more so a closed pane cannot resurrect its state.
      window.setTimeout(() => removePaneConfig(id), 0)
      setPreviewRequest((previous) => (previous?.originPaneId === id ? null : previous))
    },
    []
  )

  const setWidths = useCallback((widths: number[]): void => {
    setWorkspace((previous) => ({ ...previous, paneWidths: widths }))
  }, [])

  const setGridWidths = useCallback((gridWidths: number[]): void => {
    setWorkspace((previous) => ({ ...previous, gridWidths }))
  }, [])

  const setGridHeights = useCallback((gridHeights: number[]): void => {
    setWorkspace((previous) => ({ ...previous, gridHeights }))
  }, [])

  const setLayout = useCallback((layout: PaneLayout): void => {
    setWorkspace((previous) => ({ ...previous, layout }))
  }, [])

  const setTheme = useCallback((theme: ThemePreference): void => {
    setWorkspace((previous) => ({ ...previous, theme }))
  }, [])

  const setPreviewMaxBytes = useCallback((previewMaxBytes: number): void => {
    setWorkspace((previous) => ({ ...previous, previewMaxBytes }))
  }, [])

  const togglePinSidebar = useCallback((): void => {
    setWorkspace((previous) => ({
      ...previous,
      pinSidebarCollapsed: !previous.pinSidebarCollapsed
    }))
  }, [])

  const closeSettings = useCallback((): void => setSettingsOpen(false), [])
  const closeDiagnostics = useCallback((): void => setDiagnosticsOpen(false), [])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && event.key === ',') {
        event.preventDefault()
        setSettingsOpen(true)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [])

  const panes = useMemo(
    () =>
      workspace.paneIds.map((id, index) => (
        <Pane
          key={id}
          id={id}
          paneNumber={index + 1}
          canClose={workspace.paneIds.length > 1}
          appInfo={appInfo}
          pins={workspace.pins}
          onClose={() => closePane(id)}
          onOpenPreview={openPreview}
          onTogglePin={togglePin}
          onCopyPaths={copyPaths}
          onReveal={revealPath}
          onToast={onToast}
        />
      )),
    [
      appInfo,
      closePane,
      copyPaths,
      onToast,
      openPreview,
      revealPath,
      togglePin,
      workspace.paneIds,
      workspace.pins
    ]
  )

  return (
    <div className="app">
      <TopBar
        theme={workspace.theme}
        appInfo={appInfo}
        onThemeChange={setTheme}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenDiagnostics={() => setDiagnosticsOpen(true)}
      />

      <div className="app__body">
        <PinSidebar
          pins={workspace.pins}
          statuses={pinStatuses}
          collapsed={workspace.pinSidebarCollapsed}
          validating={validatingPins}
          onToggleCollapsed={togglePinSidebar}
          onCopy={copyPin}
          onRemove={removePin}
          onMove={movePin}
          onValidate={validatePins}
        />

        <main className="workspace">
          <LayoutBar
            layout={workspace.layout}
            paneCount={workspace.paneIds.length}
            maxPanes={MAX_PANES}
            onLayoutChange={setLayout}
            onAddPane={addPane}
          />
          <PaneArea
            layout={workspace.layout}
            paneIds={workspace.paneIds}
            widths={workspace.paneWidths}
            gridWidths={workspace.gridWidths}
            gridHeights={workspace.gridHeights}
            panes={panes}
            onWidthsChange={setWidths}
            onGridWidthsChange={setGridWidths}
            onGridHeightsChange={setGridHeights}
          />
        </main>
      </div>

      <PreviewPanel
        request={previewRequest}
        maxTextBytes={workspace.previewMaxBytes}
        onClose={closePreview}
        onToast={onToast}
        theme={resolvedTheme}
      />

      <SettingsDialog
        open={settingsOpen}
        onClose={closeSettings}
        theme={workspace.theme}
        onThemeChange={setTheme}
        previewMaxBytes={workspace.previewMaxBytes}
        onPreviewMaxBytesChange={setPreviewMaxBytes}
        appInfo={appInfo}
      />

      <DiagnosticsDialog
        open={diagnosticsOpen}
        onClose={closeDiagnostics}
        onCopyText={copyText}
      />

      <ToastHost toasts={toasts} onDismiss={dismissToast} />
    </div>
  )
}
