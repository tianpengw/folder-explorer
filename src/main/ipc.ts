import { promises as fsp } from 'node:fs'
import path, { join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, ipcMain, nativeTheme, screen, shell } from 'electron'
import type {
  AppInfo,
  DetachPreviewRequest,
  PreviewRequest,
  RevealResult,
  SearchStartRequest,
  ThemePreference
} from '../shared/types'
import { IPC } from '../shared/ipc'
import { getPathStatuses, listDirectory } from './fs-service'
import { openPreview } from './preview-service'
import { releaseMedia } from './media-protocol'
import {
  cancelSearch,
  cancelSearchesForSender,
  loadMoreSearch,
  startSearch
} from './search-service'
import { getRecentLogs, log, logError } from './logger'
import { toFileError } from './errors'

const MAX_PATH_CHARS = 32_767
const MAX_COPY_CHARS = 8 * 1024 * 1024
const MAX_PIN_PATHS = 500
const MIN_PREVIEW_BYTES = 64 * 1024
const MAX_PREVIEW_BYTES = 4 * 1024 * 1024

/** Single detached preview window; a new detach replaces the previous one. */
let detachedPreviewWindow: BrowserWindow | null = null

function assertAbsolutePath(value: unknown, label = '路径'): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label}无效`)
  }
  if (value.length > MAX_PATH_CHARS) {
    throw new Error(`${label}过长`)
  }
  if (!path.isAbsolute(value)) {
    throw new Error(`${label}必须是绝对路径`)
  }
  return value
}

function assertString(value: unknown, label: string, maxLength = 200): string {
  if (typeof value !== 'string') throw new Error(`${label}无效`)
  if (value.length > maxLength) throw new Error(`${label}过长`)
  return value
}

function senderWindow(sender: Electron.WebContents): BrowserWindow | null {
  return BrowserWindow.fromWebContents(sender)
}

export function registerIpcHandlers(): void {
  ipcMain.handle(IPC.appInfo, (): AppInfo => {
    return {
      platform: process.platform,
      isWindows: process.platform === 'win32',
      isMac: process.platform === 'darwin',
      appVersion: app.getVersion(),
      electronVersion: process.versions.electron
    }
  })

  ipcMain.handle(IPC.selectDirectory, async (event, defaultPath?: unknown) => {
    let resolvedDefault: string | undefined
    if (typeof defaultPath === 'string' && defaultPath.length > 0 && defaultPath.length <= MAX_PATH_CHARS) {
      resolvedDefault = defaultPath
    }
    const parent = senderWindow(event.sender)
    const options: Electron.OpenDialogOptions = {
      title: '选择工作目录（只读）',
      defaultPath: resolvedDefault,
      properties: ['openDirectory'],
      buttonLabel: '选择文件夹'
    }
    const result = parent
      ? await dialog.showOpenDialog(parent, options)
      : await dialog.showOpenDialog(options)
    if (result.canceled || result.filePaths.length === 0) return null
    return result.filePaths[0]
  })

  ipcMain.handle(IPC.listDirectory, async (_event, inputPath: unknown) => {
    return listDirectory(assertAbsolutePath(inputPath))
  })

  ipcMain.handle(IPC.pathStatuses, async (_event, inputPaths: unknown) => {
    if (!Array.isArray(inputPaths)) throw new Error('路径列表无效')
    if (inputPaths.length > MAX_PIN_PATHS) throw new Error('一次最多检查 500 个路径')
    const paths = inputPaths.map((value) => assertAbsolutePath(value))
    return getPathStatuses(paths)
  })

  ipcMain.handle(IPC.openPreview, async (_event, request: unknown) => {
    if (!request || typeof request !== 'object') throw new Error('预览请求无效')
    const raw = request as Partial<PreviewRequest>
    const previewRequest: PreviewRequest = {
      path: assertAbsolutePath(raw.path, '预览路径'),
      maxTextBytes:
        typeof raw.maxTextBytes === 'number' ? raw.maxTextBytes : 512 * 1024
    }
    const result = await openPreview(previewRequest)
    log('info', 'ipc', `Preview request handled: ${previewRequest.path}`)
    return result
  })

  ipcMain.handle(IPC.detachPreview, (event, request: unknown): void => {
    if (!request || typeof request !== 'object') throw new Error('预览窗口请求无效')
    const raw = request as Partial<DetachPreviewRequest>
    const previewPath = assertAbsolutePath(raw.path, '预览路径')
    const maxTextBytes =
      typeof raw.maxTextBytes === 'number' && Number.isFinite(raw.maxTextBytes)
        ? Math.min(MAX_PREVIEW_BYTES, Math.max(MIN_PREVIEW_BYTES, Math.floor(raw.maxTextBytes)))
        : 512 * 1024
    const theme: ThemePreference =
      raw.theme === 'light' || raw.theme === 'dark' ? raw.theme : 'system'
    const parent = BrowserWindow.fromWebContents(event.sender) ?? undefined

    if (detachedPreviewWindow && !detachedPreviewWindow.isDestroyed()) {
      detachedPreviewWindow.close()
      detachedPreviewWindow = null
    }

    const width = Math.min(1600, Math.max(480, Math.round(Number(raw.width) || 1024)))
    const height = Math.min(1200, Math.max(320, Math.round(Number(raw.height) || 576)))
    const dark = theme === 'dark' || (theme === 'system' && nativeTheme.shouldUseDarkColors)

    // Place the detached window where the floating panel was, clamped to the
    // work area of the display the main window is on.
    let x: number | undefined
    let y: number | undefined
    if (parent) {
      const parentBounds = parent.getBounds()
      const display = screen.getDisplayMatching(parentBounds)
      const area = display.workArea
      x = Math.round(
        Math.min(area.x + area.width - width, Math.max(area.x, parentBounds.x + (Number(raw.offsetX) || 0)))
      )
      y = Math.round(
        Math.min(area.y + area.height - height, Math.max(area.y, parentBounds.y + (Number(raw.offsetY) || 0)))
      )
    }

    const win = new BrowserWindow({
      width,
      height,
      x,
      y,
      minWidth: 360,
      minHeight: 240,
      parent,
      frame: false,
      resizable: true,
      minimizable: true,
      maximizable: true,
      fullscreenable: false,
      show: false,
      skipTaskbar: true,
      title: '预览 — Folder Explorer',
      backgroundColor: dark ? '#1c1c1e' : '#f5f5f7',
      webPreferences: {
        preload: join(__dirname, '../preload/index.js'),
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInWorker: false,
        sandbox: true,
        webSecurity: true,
        spellcheck: false
      }
    })
    detachedPreviewWindow = win
    win.once('ready-to-show', () => win.show())
    win.on('closed', () => {
      if (detachedPreviewWindow === win) detachedPreviewWindow = null
    })

    const query = {
      previewPath,
      previewMax: String(maxTextBytes),
      theme
    }
    if (process.env.ELECTRON_RENDERER_URL) {
      const url = new URL(process.env.ELECTRON_RENDERER_URL)
      for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value)
      void win.loadURL(url.toString())
    } else {
      void win.loadFile(join(__dirname, '../renderer/index.html'), { query })
    }
    log('info', 'preview', `Detached preview window opened: ${previewPath}`)
  })

  ipcMain.handle(IPC.releaseMedia, async (_event, token: unknown) => {
    if (typeof token === 'string' && token.length <= 128) releaseMedia(token)
  })

  ipcMain.handle(IPC.searchStart, async (event, request: unknown) => {
    if (!request || typeof request !== 'object') throw new Error('搜索请求无效')
    const raw = request as Partial<SearchStartRequest>
    const searchRequest: SearchStartRequest = {
      searchId: assertString(raw.searchId, '搜索会话标识', 128),
      rootPath: assertAbsolutePath(raw.rootPath, '搜索根路径'),
      query: assertString(raw.query, '搜索关键词', 200),
      includeHidden: Boolean(raw.includeHidden)
    }
    return startSearch(searchRequest, event.sender)
  })

  ipcMain.handle(IPC.searchMore, async (_event, searchId: unknown) => {
    await loadMoreSearch(assertString(searchId, '搜索会话标识', 128))
  })

  ipcMain.handle(IPC.searchCancel, async (_event, searchId: unknown) => {
    await cancelSearch(assertString(searchId, '搜索会话标识', 128))
  })

  ipcMain.handle(IPC.revealInFileManager, async (_event, inputPath: unknown): Promise<RevealResult> => {
    const target = assertAbsolutePath(inputPath)
    try {
      await fsp.lstat(target)
    } catch (error) {
      return { ok: false, error: toFileError(error, target) }
    }

    try {
      shell.showItemInFolder(target)
      log('info', 'shell', `Revealed in system file manager: ${target}`)
      return { ok: true }
    } catch (error) {
      logError('shell', `Unable to reveal ${target}`, error)
      return { ok: false, error: toFileError(error, target, '无法在系统文件管理器中显示') }
    }
  })

  ipcMain.handle(IPC.copyText, async (_event, text: unknown) => {
    if (typeof text !== 'string') throw new Error('复制内容无效')
    if (text.length > MAX_COPY_CHARS) throw new Error('复制内容过大')
    clipboard.writeText(text)
  })

  ipcMain.handle(IPC.setThemeSource, (event, theme: unknown): void => {
    if (theme !== 'system' && theme !== 'light' && theme !== 'dark') {
      throw new Error('主题设置无效')
    }
    nativeTheme.themeSource = theme as ThemePreference
    const dark = nativeTheme.shouldUseDarkColors
    // Keep the native frame, scrollbars and form popups in sync with the UI.
    BrowserWindow.fromWebContents(event.sender)?.setBackgroundColor(dark ? '#1c1c1e' : '#f5f5f7')
  })

  ipcMain.handle(IPC.getLogs, () => getRecentLogs())

  log('info', 'ipc', 'IPC handlers registered')
}

export function unregisterIpcHandlers(): void {
  for (const channel of Object.values(IPC)) {
    if (channel !== IPC.searchEvent) ipcMain.removeHandler(channel)
  }
}

export { cancelSearchesForSender }
