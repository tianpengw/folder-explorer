import path from 'node:path'
import type { EntryKind } from '../shared/types'

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'ico',
  'avif',
  'svg'
])

const PDF_EXTENSIONS = new Set(['pdf'])

const VIDEO_EXTENSIONS = new Set(['mp4', 'm4v', 'webm', 'ogv', 'ogg', 'mov'])

const OFFICE_EXTENSIONS = new Set([
  'docx',
  'docm',
  'xlsx',
  'xlsm',
  'pptx',
  'pptm',
  'doc',
  'xls',
  'ppt'
])

const LEGACY_OFFICE_EXTENSIONS = new Set(['doc', 'xls', 'ppt'])

const TEXT_EXTENSIONS = new Set([
  'txt',
  'text',
  'md',
  'markdown',
  'mdx',
  'json',
  'jsonc',
  'json5',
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
  'xhtml',
  'xml',
  'svg',
  'yaml',
  'yml',
  'toml',
  'ini',
  'cfg',
  'conf',
  'properties',
  'env',
  'csv',
  'tsv',
  'log',
  'sh',
  'bash',
  'zsh',
  'fish',
  'bat',
  'cmd',
  'ps1',
  'psm1',
  'py',
  'pyw',
  'java',
  'kt',
  'kts',
  'c',
  'h',
  'cc',
  'cpp',
  'cxx',
  'hpp',
  'hh',
  'cs',
  'fs',
  'fsx',
  'go',
  'rs',
  'rb',
  'php',
  'sql',
  'pl',
  'lua',
  'r',
  'swift',
  'dart',
  'vue',
  'svelte',
  'astro',
  'graphql',
  'gql',
  'proto',
  'tex',
  'rst',
  'adoc',
  'diff',
  'patch',
  'gitignore',
  'gitattributes',
  'editorconfig',
  'npmrc',
  'nvmrc',
  'babelrc',
  'eslintrc',
  'prettierrc',
  'dockerignore',
  'makefile',
  'cmake',
  'gradle',
  'sln',
  'csproj',
  'vcxproj',
  'xaml',
  'lock'
])

const TEXT_FILENAMES = new Set([
  'readme',
  'license',
  'licence',
  'changelog',
  'authors',
  'contributors',
  'makefile',
  'dockerfile',
  'procfile',
  'gemfile',
  'rakefile',
  'brewfile',
  'notice',
  'todo',
  'copying'
])

const TYPE_LABELS: Record<string, string> = {
  png: 'PNG 图片',
  jpg: 'JPEG 图片',
  jpeg: 'JPEG 图片',
  gif: 'GIF 图片',
  webp: 'WebP 图片',
  bmp: 'BMP 图片',
  ico: '图标',
  avif: 'AVIF 图片',
  svg: 'SVG 图像',
  pdf: 'PDF 文档',
  mp4: 'MP4 视频',
  m4v: 'M4V 视频',
  webm: 'WebM 视频',
  ogv: 'OGG 视频',
  ogg: 'OGG 媒体',
  mov: 'QuickTime 视频',
  docx: 'Word 文档',
  docm: 'Word 文档（含宏）',
  xlsx: 'Excel 工作簿',
  xlsm: 'Excel 工作簿（含宏）',
  pptx: 'PowerPoint 演示文稿',
  pptm: 'PowerPoint 演示文稿（含宏）',
  doc: '旧版 Word 文档',
  xls: '旧版 Excel 工作簿',
  ppt: '旧版 PowerPoint 演示文稿',
  txt: '文本文件',
  text: '文本文件',
  md: 'Markdown 文档',
  markdown: 'Markdown 文档',
  json: 'JSON 文件',
  js: 'JavaScript 文件',
  mjs: 'JavaScript 文件',
  cjs: 'JavaScript 文件',
  ts: 'TypeScript 文件',
  tsx: 'TypeScript 文件',
  jsx: 'JavaScript 文件',
  css: '样式表',
  html: 'HTML 文档',
  htm: 'HTML 文档',
  xml: 'XML 文档',
  yaml: 'YAML 文件',
  yml: 'YAML 文件',
  toml: 'TOML 文件',
  ini: '配置文件',
  csv: 'CSV 文件',
  log: '日志文件',
  sh: 'Shell 脚本',
  ps1: 'PowerShell 脚本',
  py: 'Python 文件',
  java: 'Java 文件',
  c: 'C 源文件',
  cpp: 'C++ 源文件',
  h: 'C/C++ 头文件',
  cs: 'C# 文件',
  go: 'Go 文件',
  rs: 'Rust 文件',
  rb: 'Ruby 文件',
  php: 'PHP 文件',
  sql: 'SQL 文件',
  zip: 'ZIP 压缩包',
  rar: 'RAR 压缩包',
  '7z': '7z 压缩包',
  exe: 'Windows 应用程序',
  dll: '动态链接库',
  msi: 'Windows 安装包',
  psd: 'Photoshop 文件',
  ai: 'Illustrator 文件',
  sketch: 'Sketch 文件',
  fig: 'Figma 文件'
}

export function extensionOf(name: string): string {
  const ext = path.extname(name)
  return ext ? ext.slice(1).toLowerCase() : ''
}

export function getTypeLabel(name: string, kind: EntryKind): string {
  if (kind === 'directory') return '文件夹'
  if (kind === 'symlink') return '符号链接'
  if (kind === 'other') return '特殊项目'
  const ext = extensionOf(name)
  return TYPE_LABELS[ext] ?? (ext ? `${ext.toUpperCase()} 文件` : '文件')
}

export function isImageFile(name: string): boolean {
  return IMAGE_EXTENSIONS.has(extensionOf(name))
}

export function isPdfFile(name: string): boolean {
  return PDF_EXTENSIONS.has(extensionOf(name))
}

export function isVideoFile(name: string): boolean {
  return VIDEO_EXTENSIONS.has(extensionOf(name))
}

export function isOfficeFile(name: string): boolean {
  return OFFICE_EXTENSIONS.has(extensionOf(name))
}

export function isLegacyOfficeFile(name: string): boolean {
  return LEGACY_OFFICE_EXTENSIONS.has(extensionOf(name))
}

export function isTextFile(name: string): boolean {
  const ext = extensionOf(name)
  if (TEXT_EXTENSIONS.has(ext)) return true
  const lower = name.toLowerCase()
  if (TEXT_FILENAMES.has(lower)) return true
  if (lower.startsWith('.') && !lower.includes('.', 1)) return true
  return ext === ''
}

export function mimeForFile(name: string): string {
  const ext = extensionOf(name)
  const mimes: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
    bmp: 'image/bmp',
    ico: 'image/x-icon',
    avif: 'image/avif',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    mp4: 'video/mp4',
    m4v: 'video/mp4',
    webm: 'video/webm',
    ogv: 'video/ogg',
    ogg: 'video/ogg',
    mov: 'video/quicktime'
  }
  return mimes[ext] ?? 'application/octet-stream'
}

export function isPreviewableImage(name: string): boolean {
  return isImageFile(name)
}
