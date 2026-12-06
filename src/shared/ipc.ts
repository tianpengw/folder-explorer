export const IPC = {
  appInfo: 'app:info',
  selectDirectory: 'dialog:select-directory',
  listDirectory: 'fs:list-directory',
  pathStatuses: 'fs:path-statuses',
  openPreview: 'preview:open',
  detachPreview: 'preview:detach',
  releaseMedia: 'preview:release-media',
  searchStart: 'search:start',
  searchMore: 'search:more',
  searchCancel: 'search:cancel',
  searchEvent: 'search:event',
  revealInFileManager: 'shell:reveal-in-file-manager',
  copyText: 'clipboard:write-text',
  setThemeSource: 'window:set-theme-source',
  getLogs: 'diagnostics:get-logs'
} as const

export type IpcChannel = (typeof IPC)[keyof typeof IPC]
