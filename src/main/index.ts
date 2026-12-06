import { app, BrowserWindow, Menu, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { registerMediaScheme, installMediaProtocol } from './media-protocol'
import { registerIpcHandlers, cancelSearchesForSender } from './ipc'
import { log, logError } from './logger'

registerMediaScheme()

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

let mainWindow: BrowserWindow | null = null

function allowedRendererUrl(url: string): boolean {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) return url.startsWith(devUrl)
  return url.startsWith(pathToFileURL(join(__dirname, '../renderer/index.html')).toString())
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'Folder Explorer — 只读文件浏览',
    backgroundColor: '#F5F5F7',
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInWorker: false,
      sandbox: true,
      webSecurity: true,
      spellcheck: false,
      allowRunningInsecureContent: false
    }
  })

  const window = mainWindow
  window.once('ready-to-show', () => window.show())

  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-attach-webview', (event) => {
    event.preventDefault()
    log('warn', 'security', 'Blocked webview attachment attempt')
  })
  window.webContents.on('render-process-gone', (_event, details) => {
    log('error', 'renderer', `Renderer process gone: ${details.reason} (${details.exitCode})`)
  })
  window.webContents.on('destroyed', () => {
    cancelSearchesForSender(window.webContents)
  })

  if (process.env.ELECTRON_RENDERER_URL) {
    void window.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    void window.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function configureApplicationMenu(): void {
  if (process.platform === 'darwin') {
    const menu = Menu.buildFromTemplate([
      {
        label: app.name,
        submenu: [
          { role: 'about' },
          { type: 'separator' },
          { role: 'hide' },
          { role: 'hideOthers' },
          { role: 'unhide' },
          { type: 'separator' },
          { role: 'quit' }
        ]
      },
      {
        label: '编辑',
        submenu: [
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' }
        ]
      },
      {
        label: '窗口',
        submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'front' }]
      }
    ])
    Menu.setApplicationMenu(menu)
  } else {
    Menu.setApplicationMenu(null)
  }
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  }
})

app.whenReady().then(() => {
  log('info', 'app', `Starting Folder Explorer on ${process.platform} ${process.arch}`)
  configureApplicationMenu()
  installMediaProtocol()
  registerIpcHandlers()

  session.defaultSession.setSpellCheckerEnabled(false)
  // Keep the engine from fetching Hunspell dictionaries from Google's CDN:
  // the app never uses spellcheck, and a local dead endpoint guarantees no
  // outbound request even if Chromium still tries to refresh dictionaries.
  session.defaultSession.setSpellCheckerDictionaryDownloadURL('http://127.0.0.1:9/')
  session.defaultSession.setPermissionCheckHandler(() => false)
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false)
  })
  session.defaultSession.setDevicePermissionHandler(() => false)

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})

app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', (event, url) => {
    if (allowedRendererUrl(url)) return
    event.preventDefault()
    log('warn', 'security', `Blocked renderer navigation to ${url}`)
  })
})

process.on('uncaughtException', (error) => {
  logError('app', 'Uncaught exception in main process', error)
})

process.on('unhandledRejection', (reason) => {
  logError('app', 'Unhandled rejection in main process', reason)
})
