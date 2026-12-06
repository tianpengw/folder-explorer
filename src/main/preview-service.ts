import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { analyse as analyseEncodings, detect as detectEncoding } from 'chardet'
import iconv from 'iconv-lite'
import type {
  FileErrorInfo,
  PreviewRequest,
  PreviewResult,
  TextPreview
} from '../shared/types'
import {
  extensionOf,
  isImageFile,
  isOfficeFile,
  isPdfFile,
  isTextFile,
  isVideoFile
} from './file-types'
import { fileError, toFileError } from './errors'
import { log, logError } from './logger'
import { OfficePreviewError, extractOfficePreview } from './office'
import { registerMediaFile } from './media-protocol'

const DEFAULT_MAX_TEXT_BYTES = 512 * 1024
const MIN_MAX_TEXT_BYTES = 64 * 1024
const MAX_MAX_TEXT_BYTES = 4 * 1024 * 1024
const BINARY_SAMPLE_BYTES = 8192

function clampMaxTextBytes(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_MAX_TEXT_BYTES
  return Math.min(MAX_MAX_TEXT_BYTES, Math.max(MIN_MAX_TEXT_BYTES, Math.floor(value)))
}

function trimIncompleteUtf8(buffer: Buffer): Buffer {
  let end = buffer.length
  let continuationCount = 0
  while (end > 0 && continuationCount < 3) {
    const byte = buffer[end - 1]
    if ((byte & 0xc0) === 0x80) {
      continuationCount += 1
      end -= 1
      continue
    }
    const needed = (byte & 0x80) === 0 ? 1 : (byte & 0xe0) === 0xc0 ? 2 : (byte & 0xf0) === 0xe0 ? 3 : (byte & 0xf8) === 0xf0 ? 4 : 1
    if (continuationCount + 1 >= needed) return buffer
    return buffer.subarray(0, end)
  }
  return buffer
}

const SIMPLIFIED_HINTS = new Set(
  '的一是不了人我在有他这为之大来以个中上们到国和地也子时道出而要于就下得可你年生自会那后能对着事其里所去行过家十用发天如然作方成者多日都三小军二无同么经法当起与好看学进种将还分此心前面又定见只主没公从软件网络数据文档测试编码内容文件预览浏览器目录搜索名称'
)
const TRADITIONAL_HINTS = new Set(
  '的一是不了人我在有他這為之大來以個中上們到國和地也子時道出而要於就下得可你年生自會那後能對著事其裡所去行過家十用發天如然作方成者多日都三小軍二無同麼經法當起與好看學進種將還分此心前面又定見只主沒公從軟體網路數據文檔測試編碼內容檔案預覽瀏覽器目錄搜尋名稱'
)

function textScore(text: string, encodingName: string, confidence: number): number {
  const han = (text.match(/[\u3400-\u9fff]/gu) ?? []).length
  const hiragana = (text.match(/[\u3040-\u309f]/gu) ?? []).length
  const katakana = (text.match(/[\u30a0-\u30ff]/gu) ?? []).length
  const halfwidthKatakana = (text.match(/[\uff61-\uff9f]/gu) ?? []).length
  const hangul = (text.match(/[\uac00-\ud7af]/gu) ?? []).length
  const latin = (text.match(/[A-Za-z]/g) ?? []).length
  const replacements = (text.match(/\ufffd/g) ?? []).length
  const controls = (text.match(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g) ?? []).length

  let simplifiedHits = 0
  let traditionalHits = 0
  for (const char of text) {
    if (SIMPLIFIED_HINTS.has(char)) simplifiedHits += 1
    if (TRADITIONAL_HINTS.has(char)) traditionalHits += 1
  }

  let score = confidence * 0.02
  score += han * 1.2 + latin * 0.05
  score += hiragana * 2 + katakana * 2 + hangul * 2.2
  score -= halfwidthKatakana * 5 + replacements * 8 + controls * 4

  if (encodingName === 'gb18030') {
    score += simplifiedHits * 3 - traditionalHits
  } else if (encodingName === 'big5') {
    score += traditionalHits * 3 - simplifiedHits
  } else if (encodingName === 'shift_jis' || encodingName === 'euc-jp') {
    score += (hiragana + katakana) * 1.5
  } else if (encodingName === 'euc-kr') {
    score += hangul * 1.2
  } else if (encodingName.includes('1252') || encodingName.includes('8859')) {
    score -= han * 1.5
  }
  return score
}

function decodeBuffer(buffer: Buffer): { text: string; encoding: string } {
  if (buffer.length === 0) return { text: '', encoding: 'UTF-8' }

  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { text: buffer.subarray(3).toString('utf8'), encoding: 'UTF-8 (BOM)' }
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: iconv.decode(buffer.subarray(2), 'utf-16le'), encoding: 'UTF-16 LE (BOM)' }
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { text: iconv.decode(buffer.subarray(2), 'utf-16be'), encoding: 'UTF-16 BE (BOM)' }
  }

  try {
    const decoder = new TextDecoder('utf-8', { fatal: true })
    return { text: decoder.decode(buffer), encoding: 'UTF-8' }
  } catch {
    // Fall through to statistical detection.
  }

  const detectedCandidates = analyseEncodings(buffer)
  const utf16Candidate = detectedCandidates.find((candidate) =>
    /utf-16|ucs-2/i.test(candidate.name)
  )
  if (utf16Candidate && iconv.encodingExists(utf16Candidate.name)) {
    return {
      text: iconv.decode(buffer, utf16Candidate.name),
      encoding: utf16Candidate.name
    }
  }

  const strongCandidate = detectedCandidates.find(
    (candidate) =>
      candidate.confidence >= 80 &&
      !/ascii/i.test(candidate.name) &&
      iconv.encodingExists(candidate.name)
  )
  if (strongCandidate) {
    const text = iconv.decode(buffer, strongCandidate.name)
    if (!text.includes('\ufffd')) {
      return { text, encoding: strongCandidate.name }
    }
  }

  // Short CJK samples often produce several equally-confident candidates
  // (GB18030 / Big5 / Shift_JIS / EUC-KR), while short Western samples can be
  // misreported as ASCII. Score decoded output by script and common-character
  // fit instead of trusting the first candidate.
  const candidateMap = new Map<string, { name: string; confidence: number }>()
  for (const candidate of detectedCandidates) {
    if (!candidate.name || /ascii/i.test(candidate.name)) continue
    candidateMap.set(candidate.name.toLowerCase(), {
      name: candidate.name,
      confidence: candidate.confidence
    })
  }
  for (const fallback of [
    'windows-1252',
    'iso-8859-1',
    'gb18030',
    'big5',
    'shift_jis',
    'euc-jp',
    'euc-kr'
  ]) {
    if (!candidateMap.has(fallback)) {
      candidateMap.set(fallback, { name: fallback, confidence: 0 })
    }
  }

  const scored: Array<{ name: string; text: string; score: number }> = []
  for (const candidate of candidateMap.values()) {
    const name = candidate.name.toLowerCase()
    if (!iconv.encodingExists(name)) continue
    try {
      const text = iconv.decode(buffer, name)
      scored.push({ name: candidate.name, text, score: textScore(text, name, candidate.confidence) })
    } catch {
      // Try the next candidate.
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score
    const priority = ['gb18030', 'big5', 'utf-8', 'shift_jis', 'euc-jp', 'euc-kr']
    const aIndex = priority.indexOf(a.name.toLowerCase())
    const bIndex = priority.indexOf(b.name.toLowerCase())
    return (aIndex < 0 ? 99 : aIndex) - (bIndex < 0 ? 99 : bIndex)
  })

  if (scored.length > 0) {
    return { text: scored[0].text, encoding: scored[0].name }
  }

  const detected = detectEncoding(buffer)
  if (detected) {
    const normalized = detected.toLowerCase()
    if (iconv.encodingExists(normalized)) {
      try {
        return {
          text: iconv.decode(buffer, normalized),
          encoding: detected
        }
      } catch {
        // Fall through to lossy UTF-8.
      }
    }
  }

  return {
    text: new TextDecoder('utf-8', { fatal: false }).decode(buffer),
    encoding: 'UTF-8（含替换字符）'
  }
}

function looksBinary(buffer: Buffer): boolean {
  if (buffer.length === 0) return false
  if (buffer.length >= 2) {
    if ((buffer[0] === 0xff && buffer[1] === 0xfe) || (buffer[0] === 0xfe && buffer[1] === 0xff)) {
      return false
    }
  }

  const sample = buffer.subarray(0, Math.min(buffer.length, BINARY_SAMPLE_BYTES))
  let suspicious = 0
  let nulCount = 0
  for (const byte of sample) {
    if (byte === 0) nulCount += 1
    const isControl = byte < 0x09 || (byte > 0x0d && byte < 0x20)
    if (isControl) suspicious += 1
  }

  if (nulCount > sample.length * 0.02) {
    // UTF-16 text without a BOM can look NUL-heavy; only classify as binary if
    // encoding detection does not recognize a UTF-16 family encoding.
    const detected = detectEncoding(sample)?.toLowerCase() ?? ''
    if (!detected.includes('utf-16') && !detected.includes('ucs-2')) return true
  }

  return suspicious / sample.length > 0.1
}

async function readTextPreview(
  filePath: string,
  maxTextBytes: number
): Promise<TextPreview> {
  const handle = await fsp.open(filePath, 'r')
  try {
    const stats = await handle.stat()
    const readSize = Math.min(stats.size, maxTextBytes)
    const buffer = Buffer.alloc(readSize)
    let offset = 0
    while (offset < readSize) {
      const { bytesRead } = await handle.read(buffer, offset, readSize - offset, offset)
      if (bytesRead === 0) break
      offset += bytesRead
    }
    const raw = buffer.subarray(0, offset)
    const truncated = offset < stats.size

    if (looksBinary(raw)) {
      return {
        kind: 'text',
        path: filePath,
        text: '',
        encoding: 'binary',
        truncated,
        bytesRead: offset,
        totalBytes: stats.size,
        maxBytes: maxTextBytes,
        warnings: ['文件看起来是二进制内容，无法作为文本预览。']
      }
    }

    const decoderInput = truncated ? trimIncompleteUtf8(raw) : raw
    const decoded = decodeBuffer(decoderInput)
    const warnings: string[] = []
    if (truncated) {
      warnings.push(
        `文件大小 ${stats.size} 字节，超过预览上限 ${maxTextBytes} 字节；仅显示前 ${maxTextBytes} 字节。`
      )
    }

    return {
      kind: 'text',
      path: filePath,
      text: decoded.text,
      encoding: decoded.encoding,
      truncated,
      bytesRead: offset,
      totalBytes: stats.size,
      maxBytes: maxTextBytes,
      warnings
    }
  } finally {
    await handle.close()
  }
}

function previewError(filePath: string, error: FileErrorInfo): PreviewResult {
  return { kind: 'error', path: filePath, error }
}

export async function openPreview(request: PreviewRequest): Promise<PreviewResult> {
  const filePath = path.resolve(request.path)
  const maxTextBytes = clampMaxTextBytes(request.maxTextBytes)

  try {
    const stats = await fsp.lstat(filePath)
    if (stats.isDirectory()) {
      return previewError(
        filePath,
        fileError('invalid', 'EISDIR', '这是一个文件夹，不能打开文件预览', filePath)
      )
    }
    if (stats.isSymbolicLink()) {
      return {
        kind: 'unsupported',
        path: filePath,
        message: '符号链接默认不跟随，无法预览',
        detail: '为避免循环和越界读取，本应用不解析符号链接指向的目标。'
      }
    }
    if (!stats.isFile()) {
      return {
        kind: 'unsupported',
        path: filePath,
        message: '此项目不是普通文件，无法预览'
      }
    }

    const ext = extensionOf(filePath)

    if (isOfficeFile(filePath)) {
      try {
        const office = await extractOfficePreview(filePath)
        return {
          kind: 'office',
          path: filePath,
          officeType: office.officeType,
          sections: office.sections,
          warnings: office.warnings,
          totalBytes: office.totalBytes,
          truncated: office.truncated
        }
      } catch (error) {
        if (error instanceof OfficePreviewError) {
          if (error.kind === 'invalid') {
            logError('preview', `Office preview failed for ${filePath}`, error)
            return previewError(
              filePath,
              fileError('invalid', 'OFFICE_INVALID', error.message, filePath)
            )
          }
          return {
            kind: 'unsupported',
            path: filePath,
            message: error.message,
            detail: error.detail
          }
        }
        throw error
      }
    }

    if (isPdfFile(filePath)) {
      const media = await registerMediaFile(filePath)
      return { kind: 'pdf', path: filePath, media, totalBytes: stats.size }
    }

    if (isImageFile(filePath)) {
      const media = await registerMediaFile(filePath)
      return { kind: 'image', path: filePath, media }
    }

    if (isVideoFile(filePath)) {
      const media = await registerMediaFile(filePath)
      return { kind: 'video', path: filePath, media, totalBytes: stats.size }
    }

    if (isTextFile(filePath) || ext === '') {
      return await readTextPreview(filePath, maxTextBytes)
    }

    // Unknown extension: attempt a conservative text sniff. Binary files are
    // rejected rather than handed to the renderer as text.
    const result = await readTextPreview(filePath, maxTextBytes)
    if (result.encoding === 'binary') {
      return {
        kind: 'unsupported',
        path: filePath,
        message: '此文件类型暂不支持应用内预览',
        detail: '可以复制路径，或使用“在系统文件管理器中显示”定位文件。'
      }
    }
    return result
  } catch (error) {
    const fileErrorInfo = toFileError(error, filePath)
    logError('preview', `Preview failed for ${filePath}`, error)
    return previewError(filePath, fileErrorInfo)
  }
}

export function logPreviewOpen(filePath: string, result: PreviewResult): void {
  log('info', 'preview', `Preview ${result.kind} opened for ${filePath}`)
}
