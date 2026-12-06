import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { openPreview } from '../src/main/preview-service'

const root = path.dirname(fileURLToPath(import.meta.url))
const fixtures = path.join(root, 'fixtures')
const textRoot = path.join(fixtures, 'text')
let tempRoot = ''
let largePath = ''
let missingPath = ''

beforeAll(async () => {
  // Dev/test fixture generation only. The application itself never writes.
  tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'folder-explorer-preview-'))
  largePath = path.join(tempRoot, 'large.txt')
  missingPath = path.join(tempRoot, 'missing.txt')
  await fsp.writeFile(largePath, 'A'.repeat(2 * 1024 * 1024))
})

afterAll(async () => {
  if (tempRoot) await fsp.rm(tempRoot, { recursive: true, force: true })
})

describe('read-only text preview', () => {
  it('prioritizes UTF-8 and preserves content', async () => {
    const result = await openPreview({
      path: path.join(textRoot, 'utf8.txt'),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.encoding).toBe('UTF-8')
    expect(result.text).toContain('你好，Folder Explorer')
    expect(result.truncated).toBe(false)
  })

  it('decodes UTF-16 with BOM', async () => {
    const result = await openPreview({
      path: path.join(textRoot, 'utf16.txt'),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.encoding).toContain('UTF-16')
    expect(result.text).toContain('UTF-16 文本')
  })

  it('detects a non-UTF-8 legacy encoding', async () => {
    const result = await openPreview({
      path: path.join(textRoot, 'gb18030.txt'),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.text).toContain('中文编码测试')
    expect(result.encoding).not.toBe('UTF-8')
  })

  it.each([
    ['cp1252.txt', 'Café déjà vu — résumé'],
    ['sjis.txt', 'こんにちは、世界。テスト'],
    ['big5.txt', '繁體中文測試'],
    ['euckr.txt', '안녕하세요 세계'],
    ['gbk.txt', '简体中文测试文件']
  ])('decodes %s without mojibake', async (file, expected) => {
    const result = await openPreview({
      path: path.join(textRoot, file),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.text).toContain(expected)
  })

  it('truncates large text to the configured limit', async () => {
    const result = await openPreview({
      path: largePath,
      maxTextBytes: 64 * 1024
    })
    expect(result.kind).toBe('text')
    if (result.kind !== 'text') return
    expect(result.truncated).toBe(true)
    expect(result.bytesRead).toBe(64 * 1024)
    expect(result.totalBytes).toBe(2 * 1024 * 1024)
    expect(result.warnings.some((warning) => warning.includes('仅显示'))).toBe(true)
  })

  it('rejects unknown binary files without exposing bytes as text', async () => {
    const result = await openPreview({
      path: path.join(textRoot, 'binary.bin'),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('unsupported')
  })

  it('integrates Office text extraction behind the preview contract', async () => {
    const result = await openPreview({
      path: path.join(fixtures, 'sample.docx'),
      maxTextBytes: 512 * 1024
    })
    expect(result.kind).toBe('office')
    if (result.kind !== 'office') return
    expect(result.officeType).toBe('docx')
    expect(result.sections[0]?.blocks.length).toBeGreaterThan(0)
  })

  it('returns structured errors for missing paths and directories', async () => {
    const missing = await openPreview({
      path: missingPath,
      maxTextBytes: 512 * 1024
    })
    expect(missing.kind).toBe('error')
    if (missing.kind === 'error') expect(missing.error.kind).toBe('not-found')

    const directory = await openPreview({
      path: textRoot,
      maxTextBytes: 512 * 1024
    })
    expect(directory.kind).toBe('error')
    if (directory.kind === 'error') expect(directory.error.kind).toBe('invalid')
  })
})
