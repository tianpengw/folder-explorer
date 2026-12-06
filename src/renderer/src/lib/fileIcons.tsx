import type { LucideIcon } from 'lucide-react'
import {
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType,
  FileVideo,
  Folder,
  FolderOpen,
  Link2,
  Presentation
} from 'lucide-react'

const CODE_EXTENSIONS = new Set([
  'js',
  'mjs',
  'cjs',
  'jsx',
  'ts',
  'mts',
  'cts',
  'tsx',
  'css',
  'scss',
  'sass',
  'less',
  'html',
  'htm',
  'xml',
  'json',
  'jsonc',
  'yaml',
  'yml',
  'toml',
  'py',
  'java',
  'kt',
  'c',
  'h',
  'cpp',
  'hpp',
  'cs',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'sh',
  'ps1',
  'bat',
  'cmd',
  'vue',
  'svelte',
  'astro',
  'swift',
  'dart'
])

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'avif', 'svg'])
const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov'])
const AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'flac', 'aac', 'm4a', 'opus'])
const ARCHIVE_EXTENSIONS = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'])
const SHEET_EXTENSIONS = new Set(['xlsx', 'xlsm', 'xls', 'csv', 'tsv'])
const SLIDE_EXTENSIONS = new Set(['pptx', 'pptm', 'ppt'])
const DOC_EXTENSIONS = new Set(['docx', 'docm', 'doc', 'pdf', 'md', 'txt', 'rtf'])

function extensionOf(name: string): string {
  const index = name.lastIndexOf('.')
  if (index <= 0 || index === name.length - 1) return ''
  return name.slice(index + 1).toLowerCase()
}

export interface FileIconProps {
  name: string
  isDirectory?: boolean
  isSymbolicLink?: boolean
  expanded?: boolean
  size?: number
  className?: string
}

export function FileTypeIcon({
  name,
  isDirectory = false,
  isSymbolicLink = false,
  expanded = false,
  size = 16,
  className
}: FileIconProps): React.JSX.Element {
  if (isSymbolicLink) {
    return <Link2 size={size} strokeWidth={1.8} className={className} aria-hidden="true" />
  }
  if (isDirectory) {
    const Icon = expanded ? FolderOpen : Folder
    return <Icon size={size} strokeWidth={1.7} className={className} aria-hidden="true" />
  }

  const ext = extensionOf(name)
  let Icon: LucideIcon = File
  if (IMAGE_EXTENSIONS.has(ext)) Icon = FileImage
  else if (VIDEO_EXTENSIONS.has(ext)) Icon = FileVideo
  else if (AUDIO_EXTENSIONS.has(ext)) Icon = FileAudio
  else if (ARCHIVE_EXTENSIONS.has(ext)) Icon = FileArchive
  else if (SHEET_EXTENSIONS.has(ext)) Icon = FileSpreadsheet
  else if (SLIDE_EXTENSIONS.has(ext)) Icon = Presentation
  else if (DOC_EXTENSIONS.has(ext)) Icon = FileText
  else if (CODE_EXTENSIONS.has(ext)) Icon = FileCode2
  else if (ext) Icon = FileType
  return <Icon size={size} strokeWidth={1.7} className={className} aria-hidden="true" />
}
