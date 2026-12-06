import { contextBridge, ipcRenderer } from 'electron'
import type { DesktopApi, SearchEvent } from '../shared/types'
import { IPC } from '../shared/ipc'

const api: DesktopApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.appInfo),
  selectDirectory: (defaultPath) => ipcRenderer.invoke(IPC.selectDirectory, defaultPath),
  listDirectory: (path) => ipcRenderer.invoke(IPC.listDirectory, path),
  getPathStatuses: (paths) => ipcRenderer.invoke(IPC.pathStatuses, paths),
  openPreview: (request) => ipcRenderer.invoke(IPC.openPreview, request),
  detachPreview: (request) => ipcRenderer.invoke(IPC.detachPreview, request),
  releaseMedia: (token) => ipcRenderer.invoke(IPC.releaseMedia, token),
  startSearch: (request) => ipcRenderer.invoke(IPC.searchStart, request),
  loadMoreSearch: (searchId) => ipcRenderer.invoke(IPC.searchMore, searchId),
  cancelSearch: (searchId) => ipcRenderer.invoke(IPC.searchCancel, searchId),
  onSearchEvent: (listener) => {
    const wrapped = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      if (!payload || typeof payload !== 'object') return
      listener(payload as SearchEvent)
    }
    ipcRenderer.on(IPC.searchEvent, wrapped)
    return () => {
      ipcRenderer.removeListener(IPC.searchEvent, wrapped)
    }
  },
  revealInFileManager: (path) => ipcRenderer.invoke(IPC.revealInFileManager, path),
  copyText: (text) => ipcRenderer.invoke(IPC.copyText, text),
  setThemeSource: (theme) => ipcRenderer.invoke(IPC.setThemeSource, theme),
  getLogs: () => ipcRenderer.invoke(IPC.getLogs)
}

contextBridge.exposeInMainWorld('desktop', api)
