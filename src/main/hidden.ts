import path from 'node:path'
import type { KoffiFunc } from 'koffi'
import { log, logError } from './logger'

const FILE_ATTRIBUTE_HIDDEN = 0x2
const INVALID_FILE_ATTRIBUTES = 0xffffffff

let getFileAttributesW: KoffiFunc<(path: string) => number> | null | undefined

function loadWindowsAttributeFn(): KoffiFunc<(path: string) => number> | null {
  if (getFileAttributesW !== undefined) return getFileAttributesW
  if (process.platform !== 'win32') {
    getFileAttributesW = null
    return null
  }

  try {
    // Loaded lazily so the app still starts (with dotfile fallback metadata) on
    // systems where the optional native binding cannot be loaded.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi') as typeof import('koffi')
    const kernel32 = koffi.load('kernel32.dll')
    getFileAttributesW = kernel32.func(
      'uint32 __stdcall GetFileAttributesW(str16)'
    ) as KoffiFunc<(path: string) => number>
    log('info', 'hidden', 'Windows hidden-attribute reader initialized')
  } catch (error) {
    logError('hidden', 'Unable to initialize Windows hidden-attribute reader', error)
    getFileAttributesW = null
  }
  return getFileAttributesW
}

export function windowsExtendedPath(input: string): string {
  if (process.platform !== 'win32') return input
  if (input.startsWith('\\\\?\\')) return input
  if (input.startsWith('\\\\')) return `\\\\?\\UNC\\${input.slice(2)}`
  return `\\\\?\\${input}`
}

export function isWindowsHiddenByAttribute(absolutePath: string): boolean {
  const fn = loadWindowsAttributeFn()
  if (!fn) return false

  try {
    const attrs = fn(windowsExtendedPath(absolutePath))
    if (attrs === INVALID_FILE_ATTRIBUTES) return false
    return (Number(attrs) & FILE_ATTRIBUTE_HIDDEN) !== 0
  } catch (error) {
    logError('hidden', `Unable to read hidden attribute for ${absolutePath}`, error)
    return false
  }
}

export function isDotfile(name: string): boolean {
  return name.startsWith('.') && name !== '.' && name !== '..'
}

export function isHiddenEntry(name: string, absolutePath: string): boolean {
  if (process.platform === 'win32') return isWindowsHiddenByAttribute(path.resolve(absolutePath))
  return isDotfile(name)
}
