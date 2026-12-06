import { XMLParser } from 'fast-xml-parser'

export type OrderedNode = Record<string, unknown> & {
  ':@'?: Record<string, string>
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  preserveOrder: true,
  trimValues: false,
  parseTagValue: false,
  parseAttributeValue: false,
  htmlEntities: true,
  processEntities: {
    enabled: true,
    maxEntitySize: 10_000,
    maxExpansionDepth: 10,
    maxTotalExpansions: 200_000,
    maxExpandedLength: 20_000_000,
    maxEntityCount: 1_000
  },
  maxNestedTags: 256
})

export function parseOrderedXml(xml: string): OrderedNode[] {
  return parser.parse(xml) as OrderedNode[]
}

export function nodeTag(node: OrderedNode): string | null {
  for (const key of Object.keys(node)) {
    if (key !== ':@' && key !== '#text') return key
  }
  return null
}

export function nodeChildren(node: OrderedNode): OrderedNode[] {
  const tag = nodeTag(node)
  if (!tag) return []
  const value = node[tag]
  return Array.isArray(value) ? (value as OrderedNode[]) : []
}

export function nodeAttributes(node: OrderedNode): Record<string, string> {
  const raw = node[':@']
  if (!raw) return {}
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(raw)) {
    result[key.startsWith('@_') ? key.slice(2) : key] = String(value)
  }
  return result
}

export function nodeText(node: OrderedNode): string {
  const value = node['#text']
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

export function findChild(node: OrderedNode, tag: string): OrderedNode | null {
  for (const child of nodeChildren(node)) {
    if (nodeTag(child) === tag) return child
  }
  return null
}

export function findDescendant(node: OrderedNode, tag: string): OrderedNode | null {
  for (const child of nodeChildren(node)) {
    if (nodeTag(child) === tag) return child
    const nested = findDescendant(child, tag)
    if (nested) return nested
  }
  return null
}

export function collectDescendants(node: OrderedNode, tag: string): OrderedNode[] {
  const result: OrderedNode[] = []
  const visit = (current: OrderedNode): void => {
    for (const child of nodeChildren(current)) {
      if (nodeTag(child) === tag) result.push(child)
      visit(child)
    }
  }
  visit(node)
  return result
}

export function textContent(node: OrderedNode): string {
  let text = ''
  const visit = (current: OrderedNode): void => {
    const tag = nodeTag(current)
    if (!tag) {
      text += nodeText(current)
      return
    }
    for (const child of nodeChildren(current)) visit(child)
  }
  visit(node)
  return text
}
