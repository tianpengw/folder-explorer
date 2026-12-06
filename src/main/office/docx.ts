import type { OfficeBlock, OfficeSection } from '../../shared/types'
import {
  collectDescendants,
  findChild,
  findDescendant,
  nodeChildren,
  nodeTag,
  nodeText,
  parseOrderedXml,
  textContent,
  type OrderedNode
} from './xml'

const MAX_BLOCKS = 30_000
const MAX_TEXT_CHARS = 5_000_000
const MAX_TABLE_ROWS = 20_000
const MAX_TABLE_CELLS = 100_000

interface ExtractionState {
  blocks: OfficeBlock[]
  chars: number
  truncated: boolean
}

function paragraphText(paragraph: OrderedNode): string {
  let output = ''
  const visit = (node: OrderedNode): void => {
    const tag = nodeTag(node)
    if (!tag) {
      output += nodeText(node)
      return
    }
    if (tag === 'w:t') {
      output += textContent(node)
      return
    }
    if (tag === 'w:tab') {
      output += '\t'
      return
    }
    if (tag === 'w:br' || tag === 'w:cr') {
      output += '\n'
      return
    }
    if (tag === 'w:noBreakHyphen') {
      output += '\u2011'
      return
    }
    if (tag === 'w:softHyphen') {
      output += '\u00ad'
      return
    }
    if (tag === 'w:delText' || tag === 'w:instrText' || tag === 'w:del') return
    for (const child of nodeChildren(node)) visit(child)
  }
  for (const child of nodeChildren(paragraph)) visit(child)
  return output.replace(/\u0000/g, '').trim()
}

function pushParagraph(state: ExtractionState, text: string): void {
  if (!text) return
  if (state.blocks.length >= MAX_BLOCKS || state.chars >= MAX_TEXT_CHARS) {
    state.truncated = true
    return
  }
  state.blocks.push({ type: 'paragraph', text })
  state.chars += text.length
}

function directChildrenByTag(node: OrderedNode, tag: string): OrderedNode[] {
  const result: OrderedNode[] = []
  for (const child of nodeChildren(node)) {
    if (nodeTag(child) === tag) result.push(child)
  }
  return result
}

function collectRows(table: OrderedNode): OrderedNode[] {
  const rows: OrderedNode[] = []
  const visit = (node: OrderedNode): void => {
    for (const child of nodeChildren(node)) {
      const tag = nodeTag(child)
      if (tag === 'w:tr') {
        rows.push(child)
      } else if (tag === 'w:sdt' || tag === 'w:sdtContent' || tag === 'w:customXml') {
        visit(child)
      }
    }
  }
  visit(table)
  return rows
}

function collectCells(row: OrderedNode): OrderedNode[] {
  const cells: OrderedNode[] = []
  const visit = (node: OrderedNode): void => {
    for (const child of nodeChildren(node)) {
      const tag = nodeTag(child)
      if (tag === 'w:tc') {
        cells.push(child)
      } else if (tag === 'w:sdt' || tag === 'w:sdtContent' || tag === 'w:customXml') {
        visit(child)
      }
    }
  }
  visit(row)
  return cells
}

function cellText(cell: OrderedNode): string {
  const lines: string[] = []
  const visit = (node: OrderedNode): void => {
    for (const child of nodeChildren(node)) {
      const tag = nodeTag(child)
      if (tag === 'w:p') {
        const text = paragraphText(child)
        if (text) lines.push(text)
      } else if (tag === 'w:tbl') {
        const rows = collectRows(child)
        for (const row of rows) {
          const cells = collectCells(row).map(cellText).filter(Boolean)
          if (cells.length > 0) lines.push(cells.join(' | '))
        }
      } else if (tag !== 'w:tcPr' && tag !== 'w:tblPr' && tag !== 'w:trPr') {
        visit(child)
      }
    }
  }
  visit(cell)
  return lines.join('\n')
}

function pushTable(state: ExtractionState, table: OrderedNode): void {
  if (state.blocks.length >= MAX_BLOCKS || state.chars >= MAX_TEXT_CHARS) {
    state.truncated = true
    return
  }

  const rows: string[][] = []
  let cellCount = 0
  for (const row of collectRows(table)) {
    if (rows.length >= MAX_TABLE_ROWS || cellCount >= MAX_TABLE_CELLS) {
      state.truncated = true
      break
    }
    const cells = collectCells(row).map((cell) => {
      cellCount += 1
      return cellText(cell)
    })
    if (cells.length > 0) rows.push(cells)
  }

  if (rows.length === 0) return
  state.blocks.push({ type: 'table', rows })
  state.chars += rows.reduce(
    (sum, row) => sum + row.reduce((rowSum, cell) => rowSum + cell.length, 0),
    0
  )
}

function walkBody(container: OrderedNode, state: ExtractionState): void {
  for (const child of nodeChildren(container)) {
    const tag = nodeTag(child)
    if (!tag) continue
    if (tag === 'w:p') {
      pushParagraph(state, paragraphText(child))
    } else if (tag === 'w:tbl') {
      pushTable(state, child)
    } else if (tag === 'w:sectPr' || tag === 'w:del') {
      continue
    } else if (
      tag === 'w:sdt' ||
      tag === 'w:sdtContent' ||
      tag === 'w:customXml' ||
      tag === 'w:body' ||
      tag === 'w:ins' ||
      tag === 'w:moveTo'
    ) {
      walkBody(child, state)
    }
  }
}

export function extractDocxText(xml: string): {
  sections: OfficeSection[]
  warnings: string[]
  truncated: boolean
} {
  const parsed = parseOrderedXml(xml)
  const documentNode = parsed.find((node) => nodeTag(node) === 'w:document')
  if (!documentNode) throw new Error('缺少 word/document.xml 文档节点')
  const body = findChild(documentNode, 'w:body')
  if (!body) throw new Error('Word 文档缺少正文节点')

  const state: ExtractionState = { blocks: [], chars: 0, truncated: false }
  walkBody(body, state)

  const warnings: string[] = []
  if (state.truncated) {
    warnings.push('文档文字量超过预览上限，已截断；不会影响原文件。')
  }
  if (state.blocks.length === 0) {
    warnings.push('文档正文中没有可提取的文字或表格内容。')
  }

  return {
    sections: [
      {
        id: 'document',
        label: '文档正文',
        blocks: state.blocks
      }
    ],
    warnings,
    truncated: state.truncated
  }
}

export function docxHasHeadings(xml: string): boolean {
  const parsed = parseOrderedXml(xml)
  const documentNode = parsed.find((node) => nodeTag(node) === 'w:document')
  if (!documentNode) return false
  const styles = collectDescendants(documentNode, 'w:pStyle')
  return styles.some((style) => {
    const attrs = style[':@']
    return Boolean(attrs && Object.values(attrs).some((value) => String(value).startsWith('Heading')))
  })
}

export { findDescendant }
