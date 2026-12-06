import { promises as fsp } from 'node:fs'
import path from 'node:path'
import JSZip from 'jszip'
import type { OfficeSection, OfficeType } from '../../shared/types'
import { extensionOf, isLegacyOfficeFile } from '../file-types'
import { log } from '../logger'
import { extractDocxText } from './docx'
import { extractPptxText } from './pptx'
import { extractXlsxText } from './xlsx'

const MAX_OFFICE_BYTES = 120 * 1024 * 1024
const MAX_XML_ENTRY_BYTES = 80 * 1024 * 1024

export type OfficePreviewFailureKind = 'unsupported' | 'encrypted' | 'too-large' | 'invalid'

export class OfficePreviewError extends Error {
  readonly kind: OfficePreviewFailureKind
  readonly detail?: string

  constructor(kind: OfficePreviewFailureKind, message: string, detail?: string) {
    super(message)
    this.name = 'OfficePreviewError'
    this.kind = kind
    this.detail = detail
  }
}

export interface OfficeExtraction {
  officeType: OfficeType
  sections: OfficeSection[]
  warnings: string[]
  truncated: boolean
  totalBytes: number
}

function isOleContainer(buffer: Buffer): boolean {
  return (
    buffer.length >= 8 &&
    buffer[0] === 0xd0 &&
    buffer[1] === 0xcf &&
    buffer[2] === 0x11 &&
    buffer[3] === 0xe0 &&
    buffer[4] === 0xa1 &&
    buffer[5] === 0xb1 &&
    buffer[6] === 0x1a &&
    buffer[7] === 0xe1
  )
}

function isZipContainer(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05 || buffer[2] === 0x07) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06 || buffer[3] === 0x08)
  )
}

async function readFileReadOnly(filePath: string): Promise<Buffer> {
  const handle = await fsp.open(filePath, 'r')
  try {
    return await handle.readFile()
  } finally {
    await handle.close()
  }
}

async function readZipXml(zip: JSZip, entryPath: string): Promise<string> {
  const entry = zip.file(entryPath)
  if (!entry) throw new Error(`缺少 ${entryPath}`)
  const raw = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
  const uncompressedSize = raw?.uncompressedSize
  if (typeof uncompressedSize === 'number' && uncompressedSize > MAX_XML_ENTRY_BYTES) {
    throw new Error(`${entryPath} 解压后过大`)
  }
  return entry.async('string')
}

function officeTypeForExtension(ext: string): OfficeType {
  if (ext === 'docx' || ext === 'docm') return 'docx'
  if (ext === 'xlsx' || ext === 'xlsm') return 'xlsx'
  return 'pptx'
}

function macroWarning(ext: string): string | null {
  if (ext === 'docm' || ext === 'xlsm' || ext === 'pptm') {
    return '文件包含宏，但宏不会被读取或执行；仅提取文字内容。'
  }
  return null
}

export async function extractOfficePreview(filePath: string): Promise<OfficeExtraction> {
  const ext = extensionOf(filePath)
  const stats = await fsp.lstat(filePath)
  if (!stats.isFile()) {
    throw new OfficePreviewError('unsupported', '只有普通文件可以预览')
  }
  if (stats.size > MAX_OFFICE_BYTES) {
    throw new OfficePreviewError(
      'too-large',
      `Office 文件超过 ${Math.round(MAX_OFFICE_BYTES / 1024 / 1024)} MB，无法在应用内预览。`
    )
  }

  if (isLegacyOfficeFile(filePath)) {
    throw new OfficePreviewError(
      'unsupported',
      `暂不支持 .${ext} 文字预览`,
      '旧版二进制 Office 格式需要外部转换器；本应用不调用 Office、LibreOffice 或系统索引。'
    )
  }

  let buffer: Buffer
  try {
    buffer = await readFileReadOnly(filePath)
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new OfficePreviewError('invalid', '无法读取 Office 文件', detail)
  }

  if (isOleContainer(buffer)) {
    throw new OfficePreviewError(
      'encrypted',
      '文件已加密，无法预览',
      'OOXML 文件可能受密码保护。应用不会尝试解密，也不会执行宏。'
    )
  }
  if (!isZipContainer(buffer)) {
    throw new OfficePreviewError('invalid', '文件不是有效的 Office Open XML 文件')
  }

  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(buffer, { checkCRC32: false, createFolders: false })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (/encrypt/i.test(message)) {
      throw new OfficePreviewError('encrypted', '文件已加密，无法预览')
    }
    throw new OfficePreviewError('invalid', '无法解析 Office 压缩包', message)
  }

  const officeType = officeTypeForExtension(ext)
  let extracted: { sections: OfficeSection[]; warnings: string[]; truncated: boolean }

  try {
    if (officeType === 'docx') {
      const xml = await readZipXml(zip, 'word/document.xml')
      extracted = extractDocxText(xml)
    } else if (officeType === 'xlsx') {
      extracted = await extractXlsxText(zip)
    } else {
      extracted = await extractPptxText(zip)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new OfficePreviewError('invalid', 'Office 文字提取失败', message)
  }

  const warnings = extracted.warnings.slice()
  const macro = macroWarning(ext)
  if (macro) warnings.unshift(macro)

  log(
    'info',
    'office',
    `Extracted ${officeType} text from ${path.basename(filePath)}: ` +
      `${extracted.sections.length} sections, ${stats.size} bytes`
  )

  return {
    officeType,
    sections: extracted.sections,
    warnings,
    truncated: extracted.truncated,
    totalBytes: stats.size
  }
}
