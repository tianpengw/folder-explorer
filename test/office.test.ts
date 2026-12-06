import { describe, expect, it } from 'vitest'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { OfficePreviewError, extractOfficePreview } from '../src/main/office'

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures')

function fixture(name: string): string {
  return path.join(fixtures, name)
}

describe('office text extraction', () => {
  it('extracts docx paragraphs and table cells in document order', async () => {
    const result = await extractOfficePreview(fixture('sample.docx'))
    expect(result.officeType).toBe('docx')
    expect(result.sections).toHaveLength(1)
    const blocks = result.sections[0].blocks
    expect(blocks[0]).toEqual({ type: 'paragraph', text: 'Docx 标题' })
    expect(blocks[1]).toEqual({ type: 'paragraph', text: '第一段正文' })
    expect(blocks[2]).toEqual({
      type: 'table',
      rows: [
        ['单元格 A1', '单元格 B1'],
        ['单元格 A2', '多行\n单元格 B2']
      ]
    })
    expect(blocks[3]).toEqual({ type: 'paragraph', text: '结尾段落' })
  })

  it('extracts xlsx worksheet order and cell text without styles', async () => {
    const result = await extractOfficePreview(fixture('sample.xlsx'))
    expect(result.officeType).toBe('xlsx')
    expect(result.sections.map((section) => section.label)).toEqual([
      '工作表：数据表',
      '工作表：第二页'
    ])
    const first = result.sections[0].blocks[0]
    expect(first.type).toBe('table')
    if (first.type !== 'table') throw new Error('expected table')
    expect(first.rows[0]).toEqual(['名称', '数量', '启用'])
    expect(first.rows[1]).toEqual(['苹果', '42', 'TRUE'])
    expect(first.rows[2]).toEqual(['香蕉', '3.5', '', '=SUM(B2:B3)'])
    const second = result.sections[1].blocks[0]
    if (second.type !== 'table') throw new Error('expected table')
    expect(second.rows[0]).toEqual(['第二张工作表'])
  })

  it('extracts pptx slide text in order', async () => {
    const result = await extractOfficePreview(fixture('sample.pptx'))
    expect(result.officeType).toBe('pptx')
    expect(result.sections).toHaveLength(2)
    expect(result.sections[0].label).toBe('幻灯片 1')
    const firstTexts = result.sections[0].blocks
      .filter((block) => block.type === 'paragraph')
      .map((block) => block.text)
    expect(firstTexts).toContain('第一张幻灯片')
    expect(firstTexts).toContain('占位符正文')
    expect(firstTexts).toContain('表格左')
    expect(firstTexts).toContain('表格右')
    const secondTexts = result.sections[1].blocks
      .filter((block) => block.type === 'paragraph')
      .map((block) => block.text)
    expect(secondTexts).toContain('第二张幻灯片')
    expect(secondTexts).toContain('文本框文字')
  })

  it.each([
    ['sample.docm', 'docx'],
    ['sample.xlsm', 'xlsx'],
    ['sample.pptm', 'pptx']
  ])('reads %s as text and warns without executing macros', async (file, type) => {
    const result = await extractOfficePreview(fixture(file))
    expect(result.officeType).toBe(type)
    expect(result.warnings.some((warning) => warning.includes('宏'))).toBe(true)
  })

  it('rejects legacy binary Office formats with a clear message', async () => {
    await expect(extractOfficePreview(fixture('legacy.doc'))).rejects.toMatchObject({
      name: 'OfficePreviewError',
      kind: 'unsupported'
    })
    try {
      await extractOfficePreview(fixture('legacy.doc'))
    } catch (error) {
      expect(error).toBeInstanceOf(OfficePreviewError)
      expect((error as OfficePreviewError).message).toContain('暂不支持')
    }
  })

  it('reports encrypted OOXML containers', async () => {
    await expect(extractOfficePreview(fixture('encrypted.docx'))).rejects.toMatchObject({
      kind: 'encrypted'
    })
  })

  it('reports invalid OOXML containers', async () => {
    await expect(extractOfficePreview(fixture('broken.docx'))).rejects.toMatchObject({
      kind: 'invalid'
    })
  })
})
