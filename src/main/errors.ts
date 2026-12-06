import type { FileErrorInfo, FileErrorKind } from '../shared/types'

const KIND_BY_CODE: Record<string, FileErrorKind> = {
  EACCES: 'permission',
  EPERM: 'permission',
  ENOENT: 'not-found',
  ENOTDIR: 'invalid',
  EISDIR: 'invalid',
  EBUSY: 'busy',
  EAGAIN: 'busy',
  EMFILE: 'busy',
  ENFILE: 'busy',
  ENAMETOOLONG: 'invalid',
  ELOOP: 'invalid',
  EINVAL: 'invalid',
  ENOSPC: 'unknown',
  EIO: 'unknown'
}

const MESSAGE_BY_CODE: Record<string, string> = {
  EACCES: '没有权限访问此路径',
  EPERM: '没有权限访问此路径',
  ENOENT: '路径不存在或已被移动',
  ENOTDIR: '路径不是文件夹',
  EISDIR: '这是一个文件夹，不能作为文件打开',
  EBUSY: '文件正被占用或无法读取',
  EAGAIN: '文件暂时不可用，请稍后重试',
  EMFILE: '同时打开的文件过多，请稍后重试',
  ENFILE: '系统打开的文件过多，请稍后重试',
  ENAMETOOLONG: '路径过长，无法访问',
  ELOOP: '符号链接存在循环',
  EINVAL: '路径格式无效',
  ENOSPC: '磁盘空间不足',
  EIO: '读取文件时发生 I/O 错误'
}

export function friendlyMessageForCode(code: string, fallback?: string): string {
  return MESSAGE_BY_CODE[code] ?? fallback ?? '读取时发生未知错误'
}

export function kindForCode(code: string): FileErrorKind {
  return KIND_BY_CODE[code] ?? 'unknown'
}

export function toFileError(error: unknown, path?: string, fallbackMessage?: string): FileErrorInfo {
  const candidate = error as NodeJS.ErrnoException | undefined
  const code = typeof candidate?.code === 'string' ? candidate.code : 'UNKNOWN'
  return {
    code,
    kind: kindForCode(code),
    message: friendlyMessageForCode(code, fallbackMessage),
    path
  }
}

export function fileError(
  kind: FileErrorKind,
  code: string,
  message: string,
  path?: string
): FileErrorInfo {
  return { kind, code, message, path }
}
