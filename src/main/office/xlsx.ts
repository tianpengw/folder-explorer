import path from 'node:path'
import type JSZip from 'jszip'
import type { OfficeSection } from '../../shared/types'
import {
  collectDescendants,
  findChild,
  findDescendant,
  nodeAttributes,
  nodeChildren,
  nodeTag,
  parseOrderedXml,
  textContent,
  type OrderedNode
} from './xml'

const MAX_ROWS_PER_SHEET = 10_000
const MAX_CELLS_PER_SHEET = 50_000
const MAX_SHARED_STRINGS = 200_000
const MAX_SHEETS = 100
const MAX_ENTRY_BYTES = 80 * 1024 * 1024

interface SheetDescriptor {
  name: string
  relationshipId: string
  path: string
}

interface Extraction {
  sections: OfficeSection[]
  warnings: string[]
  truncated: boolean
}

function documentRoot(nodes: OrderedNode[]): OrderedNode {
  return { root: nodes } as OrderedNode
}

function normalizeZipPath(baseDir: string, target: string): string {
  const clean = target.replace(/\\/g, '/')
  if (clean.startsWith('/')) return clean.slice(1)
  return path.posix.normalize(path.posix.join(baseDir, clean))
}

async function readXml(zip: JSZip, filePath: string): Promise<string> {
  const entry = zip.file(filePath)
  if (!entry) throw new Error(`缺少 ${filePath}`)
  const raw = (entry as unknown as { _data?: { uncompressedSize?: number } })._data
  const uncompressedSize = raw?.uncompressedSize
  if (typeof uncompressedSize === 'number' && uncompressedSize > MAX_ENTRY_BYTES) {
    throw new Error(`${filePath} 解压后过大`)
  }
  return entry.async('string')
}

function relationshipMap(xml: string): Map<string, string> {
  const root = documentRoot(parseOrderedXml(xml))
  const map = new Map<string, string>()
  for (const relationship of collectDescendants(root, 'Relationship')) {
    const attrs = nodeAttributes(relationship)
    const id = attrs.Id
    const target = attrs.Target
    if (id && target) map.set(id, target)
  }
  return map
}

function sharedStringsText(node: OrderedNode): string {
  let text = ''
  const visit = (current: OrderedNode): void => {
    const tag = nodeTag(current)
    if (tag === 'rPh') return
    if (tag === 't') {
      text += textContent(current)
      return
    }
    for (const child of nodeChildren(current)) visit(child)
  }
  visit(node)
  return text
}

async function loadSharedStrings(zip: JSZip): Promise<string[]> {
  const entry = zip.file('xl/sharedStrings.xml')
  if (!entry) return []
  const xml = await readXml(zip, 'xl/sharedStrings.xml')
  const root = documentRoot(parseOrderedXml(xml))
  const strings: string[] = []
  for (const item of collectDescendants(root, 'si')) {
    if (strings.length >= MAX_SHARED_STRINGS) break
    strings.push(sharedStringsText(item))
  }
  return strings
}

function columnIndex(cellRef: string): number {
  const letters = /^([A-Z]+)/i.exec(cellRef)?.[1]?.toUpperCase()
  if (!letters) return -1
  let result = 0
  for (const char of letters) {
    result = result * 26 + (char.charCodeAt(0) - 64)
  }
  return result - 1
}

function cellText(cell: OrderedNode, sharedStrings: string[]): string {
  const attrs = nodeAttributes(cell)
  const type = attrs.t ?? ''
  const valueNode = findChild(cell, 'v')
  const inlineNode = findChild(cell, 'is')
  const formulaNode = findChild(cell, 'f')

  if (type === 's') {
    const raw = valueNode ? textContent(valueNode).trim() : ''
    const index = Number.parseInt(raw, 10)
    return Number.isFinite(index) ? (sharedStrings[index] ?? '#REF!') : ''
  }

  if (type === 'inlineStr' && inlineNode) {
    return textContent(inlineNode).replace(/\u0000/g, '')
  }

  if (type === 'b') {
    const raw = valueNode ? textContent(valueNode).trim() : ''
    if (raw === '1') return 'TRUE'
    if (raw === '0') return 'FALSE'
    return raw
  }

  if (type === 'e') {
    return valueNode ? textContent(valueNode).trim() : ''
  }

  if (valueNode) {
    const value = textContent(valueNode).replace(/\u0000/g, '')
    if (value !== '') return value
  }

  if (formulaNode) {
    const formula = textContent(formulaNode).replace(/\u0000/g, '')
    return formula ? `=${formula}` : ''
  }

  return ''
}

function extractSheet(
  xml: string,
  sharedStrings: string[]
): { rows: string[][]; truncated: boolean; totalRows: number } {
  const root = documentRoot(parseOrderedXml(xml))
  const sheetData = findDescendant(root, 'sheetData')
  if (!sheetData) return { rows: [], truncated: false, totalRows: 0 }

  const rows: string[][] = []
  let totalCells = 0
  let totalRows = 0
  let truncated = false

  for (const rowNode of nodeChildren(sheetData)) {
    if (nodeTag(rowNode) !== 'row') continue
    totalRows += 1
    if (rows.length >= MAX_ROWS_PER_SHEET || totalCells >= MAX_CELLS_PER_SHEET) {
      truncated = true
      break
    }

    const cells = nodeChildren(rowNode).filter((child) => nodeTag(child) === 'c')
    if (cells.length === 0) continue

    const values: string[] = []
    let fallbackIndex = 0
    for (const cell of cells) {
      if (totalCells >= MAX_CELLS_PER_SHEET) {
        truncated = true
        break
      }
      const attrs = nodeAttributes(cell)
      const ref = attrs.r ?? ''
      const parsedIndex = columnIndex(ref)
      const index = parsedIndex >= 0 ? parsedIndex : fallbackIndex
      fallbackIndex = index + 1
      if (index > 16_383) continue
      while (values.length <= index) values.push('')
      values[index] = cellText(cell, sharedStrings)
      totalCells += 1
    }

    while (values.length > 0 && values[values.length - 1] === '') values.pop()
    if (values.length > 0) rows.push(values)
  }

  return { rows, truncated, totalRows }
}

export async function extractXlsxText(zip: JSZip): Promise<Extraction> {
  const workbookXml = await readXml(zip, 'xl/workbook.xml')
  const workbookRoot = documentRoot(parseOrderedXml(workbookXml))
  const sheetsNode = findDescendant(workbookRoot, 'sheets')

  const relsEntry = zip.file('xl/_rels/workbook.xml.rels')
  const relationships = relsEntry
    ? relationshipMap(await readXml(zip, 'xl/_rels/workbook.xml.rels'))
    : new Map<string, string>()

  const sheets: SheetDescriptor[] = []
  if (sheetsNode) {
    for (const sheetNode of collectDescendants(sheetsNode, 'sheet')) {
      const attrs = nodeAttributes(sheetNode)
      const name = attrs.name ?? `工作表 ${sheets.length + 1}`
      const relationshipId = attrs['r:id'] ?? attrs.id ?? ''
      const target = relationships.get(relationshipId)
      if (!target) continue
      sheets.push({
        name,
        relationshipId,
        path: normalizeZipPath('xl', target)
      })
    }
  }

  if (sheets.length === 0) {
    const fallback = Object.keys(zip.files)
      .filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numberA = Number(/sheet(\d+)/i.exec(a)?.[1] ?? 0)
        const numberB = Number(/sheet(\d+)/i.exec(b)?.[1] ?? 0)
        return numberA - numberB
      })
    fallback.forEach((sheetPath, index) => {
      sheets.push({
        name: `工作表 ${index + 1}`,
        relationshipId: '',
        path: sheetPath
      })
    })
  }

  if (sheets.length === 0) throw new Error('工作簿中没有工作表')

  const sharedStrings = await loadSharedStrings(zip)
  const sections: OfficeSection[] = []
  const warnings: string[] = [
    '单元格按存储值显示，不包含样式、图表、图片与宏；日期可能显示为序列值。'
  ]
  let truncated = false

  for (const sheet of sheets.slice(0, MAX_SHEETS)) {
    try {
      const xml = await readXml(zip, sheet.path)
      const extracted = extractSheet(xml, sharedStrings)
      truncated ||= extracted.truncated
      sections.push({
        id: `sheet-${sections.length + 1}`,
        label: `工作表：${sheet.name}`,
        note:
          extracted.rows.length === 0
            ? '空工作表，或没有可显示的单元格文本。'
            : '空单元格保留占位；列按 A、B、C 顺序对齐。',
        blocks: extracted.rows.length > 0 ? [{ type: 'table', rows: extracted.rows }] : []
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      warnings.push(`工作表“${sheet.name}”读取失败：${detail}`)
      sections.push({
        id: `sheet-${sections.length + 1}`,
        label: `工作表：${sheet.name}`,
        note: '无法读取此工作表数据。',
        blocks: []
      })
    }
  }

  if (sheets.length > MAX_SHEETS) {
    truncated = true
    warnings.push(`工作表数量超过 ${MAX_SHEETS} 个，仅显示前 ${MAX_SHEETS} 个。`)
  }
  if (truncated) {
    warnings.push('单元格或行数超过预览上限，部分内容已截断；不会影响原文件。')
  }

  return { sections, warnings, truncated }
}
