import path from 'node:path'
import type JSZip from 'jszip'
import type { OfficeSection } from '../../shared/types'
import {
  collectDescendants,
  nodeAttributes,
  nodeChildren,
  nodeTag,
  parseOrderedXml,
  textContent,
  type OrderedNode
} from './xml'

const MAX_SLIDES = 500
const MAX_PARAGRAPHS_PER_SLIDE = 2_000
const MAX_TEXT_CHARS = 5_000_000
const MAX_ENTRY_BYTES = 80 * 1024 * 1024

interface SlideDescriptor {
  path: string
  number: number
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

function paragraphText(paragraph: OrderedNode): string {
  let text = ''
  const visit = (node: OrderedNode): void => {
    const tag = nodeTag(node)
    if (!tag) {
      text += nodeTextValue(node)
      return
    }
    if (tag === 'a:t') {
      text += textContent(node)
      return
    }
    if (tag === 'a:br') {
      text += '\n'
      return
    }
    if (tag === 'a:rPh') return
    for (const child of nodeChildren(node)) visit(child)
  }
  for (const child of nodeChildren(paragraph)) visit(child)
  return text.replace(/\u0000/g, '').trim()
}

function nodeTextValue(node: OrderedNode): string {
  const value = node['#text']
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

export async function extractPptxText(zip: JSZip): Promise<Extraction> {
  const presentationXml = await readXml(zip, 'ppt/presentation.xml')

  const relsEntry = zip.file('ppt/_rels/presentation.xml.rels')
  const relMap = relsEntry
    ? relationshipMap(await readXml(zip, 'ppt/_rels/presentation.xml.rels'))
    : new Map<string, string>()

  const root = documentRoot(parseOrderedXml(presentationXml))
  const ids = collectDescendants(root, 'sldId')
  const slides: SlideDescriptor[] = []
  for (const node of ids) {
    const attrs = nodeAttributes(node)
    const relationshipId = attrs['r:id'] ?? ''
    const target = relMap.get(relationshipId)
    if (!target) continue
    slides.push({
      path: normalizeZipPath('ppt', target),
      number: slides.length + 1
    })
  }

  if (slides.length === 0) {
    const fallback = Object.keys(zip.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort((a, b) => {
        const numberA = Number(/slide(\d+)/i.exec(a)?.[1] ?? 0)
        const numberB = Number(/slide(\d+)/i.exec(b)?.[1] ?? 0)
        return numberA - numberB
      })
    fallback.forEach((slidePath, index) => {
      slides.push({ path: slidePath, number: index + 1 })
    })
  }

  const sections: OfficeSection[] = []
  const warnings: string[] = [
    '仅提取幻灯片中的文本框、占位符和表格文字；不包含备注、图表、动画与嵌入对象。'
  ]
  let truncated = false
  let totalChars = 0

  for (const slide of slides.slice(0, MAX_SLIDES)) {
    try {
      const xml = await readXml(zip, slide.path)
      const slideRoot = documentRoot(parseOrderedXml(xml))
      const paragraphs: string[] = []
      for (const paragraph of collectDescendants(slideRoot, 'a:p')) {
        if (paragraphs.length >= MAX_PARAGRAPHS_PER_SLIDE || totalChars >= MAX_TEXT_CHARS) {
          truncated = true
          break
        }
        const text = paragraphText(paragraph)
        if (!text) continue
        paragraphs.push(text)
        totalChars += text.length
      }

      sections.push({
        id: `slide-${slide.number}`,
        label: `幻灯片 ${slide.number}`,
        note: paragraphs.length === 0 ? '此幻灯片没有可提取的文字。' : undefined,
        blocks: paragraphs.map((text) => ({ type: 'paragraph', text }))
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      warnings.push(`幻灯片 ${slide.number} 读取失败：${detail}`)
      sections.push({
        id: `slide-${slide.number}`,
        label: `幻灯片 ${slide.number}`,
        note: '无法读取此幻灯片。',
        blocks: []
      })
    }
  }

  if (slides.length > MAX_SLIDES) {
    truncated = true
    warnings.push(`幻灯片数量超过 ${MAX_SLIDES} 页，仅显示前 ${MAX_SLIDES} 页。`)
  }
  if (truncated) {
    warnings.push('文字量或页数超过预览上限，部分内容已截断；不会影响原文件。')
  }

  return { sections, warnings, truncated }
}
