import type { DisplayMode, EntryInfo, SortState } from '@shared/types'

const collator = new Intl.Collator('zh-CN', {
  numeric: true,
  sensitivity: 'base'
})

export function parseExclusionTerms(input: string): string[] {
  return input
    .split(/[,，;\n]+/)
    .map((term) => term.trim())
    .filter(Boolean)
}

export function normalizeRelativePath(rootPath: string, childPath: string): string {
  const normalize = (value: string): string => value.replace(/\\/g, '/').replace(/\/+$/, '')
  const root = normalize(rootPath)
  const child = normalize(childPath)
  if (child === root) return ''
  if (root === '/') return child.replace(/^\/+/, '')
  if (child.startsWith(`${root}/`)) return child.slice(root.length + 1)
  return child
}

export function matchesExclusion(
  name: string,
  relativePath: string,
  terms: readonly string[],
  caseSensitive: boolean
): boolean {
  if (terms.length === 0) return false
  const nameValue = caseSensitive ? name : name.toLocaleLowerCase()
  const relativeValue = caseSensitive ? relativePath : relativePath.toLocaleLowerCase()
  return terms.some((term) => {
    const value = caseSensitive ? term : term.toLocaleLowerCase()
    return nameValue.includes(value) || relativeValue.includes(value)
  })
}

export interface VisibilityOptions {
  displayMode: DisplayMode
  hideHidden: boolean
  includeTerms: readonly string[]
  exclusionTerms: readonly string[]
  /** Shared by include and exclude filters. */
  exclusionCaseSensitive: boolean
  rootPath: string
}

export function isEntryVisible(entry: EntryInfo, options: VisibilityOptions): boolean {
  if (options.hideHidden && entry.hidden) return false
  if (options.displayMode === 'folders' && !entry.isDirectory) return false
  const relativePath =
    options.exclusionTerms.length > 0 || (options.includeTerms.length > 0 && !entry.isDirectory)
      ? normalizeRelativePath(options.rootPath, entry.path)
      : ''
  if (options.includeTerms.length > 0 && !entry.isDirectory) {
    if (
      !matchesExclusion(
        entry.name,
        relativePath,
        options.includeTerms,
        options.exclusionCaseSensitive
      )
    ) {
      return false
    }
  }
  if (options.exclusionTerms.length > 0) {
    if (
      matchesExclusion(
        entry.name,
        relativePath,
        options.exclusionTerms,
        options.exclusionCaseSensitive
      )
    ) {
      return false
    }
  }
  return true
}

function entryRank(entry: EntryInfo): number {
  if (entry.isDirectory) return 0
  if (entry.isSymbolicLink) return 2
  return 1
}

function compareValues(
  a: EntryInfo,
  b: EntryInfo,
  sort: SortState
): number {
  switch (sort.key) {
    case 'type':
      return collator.compare(a.typeLabel, b.typeLabel)
    case 'size':
      return a.size - b.size
    case 'modified':
      return a.modifiedMs - b.modifiedMs
    case 'flags': {
      const flagA = `${a.isSymbolicLink ? 1 : 0}${a.hidden ? 1 : 0}${a.error ? 1 : 0}`
      const flagB = `${b.isSymbolicLink ? 1 : 0}${b.hidden ? 1 : 0}${b.error ? 1 : 0}`
      return flagA.localeCompare(flagB)
    }
    case 'name':
    default:
      return collator.compare(a.name, b.name)
  }
}

export function sortEntries(entries: readonly EntryInfo[], sort: SortState): EntryInfo[] {
  const direction = sort.direction === 'asc' ? 1 : -1
  return entries.slice().sort((a, b) => {
    const rankDelta = entryRank(a) - entryRank(b)
    if (rankDelta !== 0) return rankDelta
    const valueDelta = compareValues(a, b, sort)
    if (valueDelta !== 0) return valueDelta * direction
    const pathDelta = collator.compare(a.name, b.name)
    if (pathDelta !== 0) return pathDelta * direction
    return a.path.localeCompare(b.path)
  })
}

export function nextSortState(current: SortState, key: SortState['key']): SortState {
  if (current.key === key) {
    return { key, direction: current.direction === 'asc' ? 'desc' : 'asc' }
  }
  return { key, direction: 'asc' }
}

export function matchesSearchQuery(name: string, query: string): boolean {
  const normalizedQuery = query.trim().normalize('NFC').toLocaleLowerCase()
  if (!normalizedQuery) return false
  return name.normalize('NFC').toLocaleLowerCase().includes(normalizedQuery)
}
