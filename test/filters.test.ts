import { describe, expect, it } from 'vitest'
import type { EntryInfo } from '../src/shared/types'
import {
  isEntryVisible,
  matchesExclusion,
  nextSortState,
  normalizeRelativePath,
  parseExclusionTerms,
  sortEntries
} from '../src/renderer/src/lib/filters'
import {
  breadcrumbSegments,
  formatBytes,
  parentPathOf,
  pathBaseName
} from '../src/renderer/src/lib/format'

function entry(
  name: string,
  overrides: Partial<EntryInfo> = {}
): EntryInfo {
  return {
    name,
    path: `C:\\root\\${name}`,
    parentPath: 'C:\\root',
    kind: 'file',
    isDirectory: false,
    isFile: true,
    isSymbolicLink: false,
    hidden: false,
    size: 0,
    modifiedMs: 0,
    extension: name.includes('.') ? name.split('.').pop() ?? '' : '',
    typeLabel: '文件',
    ...overrides
  }
}

describe('exclusion filter', () => {
  it('parses comma, Chinese comma, semicolon and newline separated terms', () => {
    expect(parseExclusionTerms(' node_modules，dist; .git\ncoverage,, ')).toEqual([
      'node_modules',
      'dist',
      '.git',
      'coverage'
    ])
  })

  it('matches name or relative path, case-insensitively by default', () => {
    expect(matchesExclusion('Build', 'src/Build', ['build'], false)).toBe(true)
    expect(matchesExclusion('Build', 'src/Build', ['build'], true)).toBe(false)
    expect(matchesExclusion('main.ts', 'src/main.ts', ['src', 'test'], false)).toBe(true)
    expect(matchesExclusion('main.ts', 'src/main.ts', ['test'], false)).toBe(false)
  })

  it('normalizes Windows and POSIX relative paths', () => {
    expect(normalizeRelativePath('C:\\root', 'C:\\root\\a\\b.txt')).toBe('a/b.txt')
    expect(normalizeRelativePath('/root', '/root/a/b.txt')).toBe('a/b.txt')
  })

  it('applies display mode, hidden toggle and exclusion together', () => {
    const hidden = entry('secret.txt', { hidden: true })
    const folder = entry('node_modules', { isDirectory: true, kind: 'directory' })
    const file = entry('readme.md')
    const base = {
      displayMode: 'all' as const,
      hideHidden: true,
      includeTerms: [] as string[],
      exclusionTerms: ['node_modules'],
      exclusionCaseSensitive: false,
      rootPath: 'C:\\root'
    }
    expect(isEntryVisible(hidden, base)).toBe(false)
    expect(isEntryVisible(folder, base)).toBe(false)
    expect(isEntryVisible(file, base)).toBe(true)
    expect(isEntryVisible(file, { ...base, hideHidden: false })).toBe(true)
    expect(isEntryVisible(file, { ...base, displayMode: 'folders' })).toBe(false)
  })

  it('keeps only files matching an include filter, but keeps folders for navigation', () => {
    const match = entry('readme.md')
    const other = entry('notes.txt')
    const nested = entry('main.ts', { path: 'C:\\root\\src\\main.ts' })
    const folder = entry('docs', { isDirectory: true, isFile: false, kind: 'directory' })
    const base = {
      displayMode: 'all' as const,
      hideHidden: false,
      includeTerms: ['readme'],
      exclusionTerms: [] as string[],
      exclusionCaseSensitive: false,
      rootPath: 'C:\\root'
    }
    expect(isEntryVisible(match, base)).toBe(true)
    expect(isEntryVisible(other, base)).toBe(false)
    expect(isEntryVisible(folder, base)).toBe(true)
    expect(isEntryVisible(nested, { ...base, includeTerms: ['src', 'readme'] })).toBe(true)
    expect(isEntryVisible(other, { ...base, includeTerms: ['src', 'readme'] })).toBe(false)
    expect(isEntryVisible(match, { ...base, includeTerms: ['README'], exclusionCaseSensitive: true })).toBe(false)
    expect(isEntryVisible(match, { ...base, includeTerms: ['README'], exclusionCaseSensitive: false })).toBe(true)
  })

  it('combines include and exclude filters', () => {
    const keep = entry('readme.md')
    const excluded = entry('readme-old.md')
    const base = {
      displayMode: 'all' as const,
      hideHidden: true,
      includeTerms: ['readme'],
      exclusionTerms: ['old'],
      exclusionCaseSensitive: false,
      rootPath: 'C:\\root'
    }
    expect(isEntryVisible(keep, base)).toBe(true)
    expect(isEntryVisible(excluded, base)).toBe(false)
    expect(isEntryVisible(entry('notes.md'), base)).toBe(false)
  })
})

describe('sorting', () => {
  it('keeps folders before files and applies direction within groups', () => {
    const entries = [
      entry('b.txt', { size: 10 }),
      entry('a.txt', { size: 30 }),
      entry('z-folder', { isDirectory: true, kind: 'directory' }),
      entry('a-folder', { isDirectory: true, kind: 'directory' })
    ]
    const ascending = sortEntries(entries, { key: 'name', direction: 'asc' })
    expect(ascending.map((item) => item.name)).toEqual([
      'a-folder',
      'z-folder',
      'a.txt',
      'b.txt'
    ])
    const descending = sortEntries(entries, { key: 'name', direction: 'desc' })
    expect(descending.map((item) => item.name)).toEqual([
      'z-folder',
      'a-folder',
      'b.txt',
      'a.txt'
    ])
    const sizeDesc = sortEntries(entries, { key: 'size', direction: 'desc' })
    expect(sizeDesc.slice(2).map((item) => item.name)).toEqual(['a.txt', 'b.txt'])
  })

  it('toggles the direction when the same column is selected', () => {
    expect(nextSortState({ key: 'name', direction: 'asc' }, 'name')).toEqual({
      key: 'name',
      direction: 'desc'
    })
    expect(nextSortState({ key: 'name', direction: 'desc' }, 'size')).toEqual({
      key: 'size',
      direction: 'asc'
    })
  })
})

describe('path and display helpers', () => {
  it('formats bytes with stable units', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(1024)).toBe('1.00 KB')
    expect(formatBytes(10 * 1024 * 1024)).toBe('10.0 MB')
  })

  it('handles drive and UNC breadcrumbs', () => {
    expect(breadcrumbSegments('C:\\Users\\demo\\Docs', 'win32').map((part) => part.label)).toEqual([
      'C:',
      'Users',
      'demo',
      'Docs'
    ])
    expect(breadcrumbSegments('\\\\server\\share\\a', 'win32')[0]?.path).toBe(
      '\\\\server\\share'
    )
  })

  it('extracts base and parent paths for both separators', () => {
    expect(pathBaseName('C:\\Users\\demo\\file.txt')).toBe('file.txt')
    expect(parentPathOf('C:\\Users\\demo\\file.txt')).toBe('C:\\Users\\demo')
    expect(pathBaseName('/home/demo/file.txt')).toBe('file.txt')
    expect(parentPathOf('/home/demo/file.txt')).toBe('/home/demo')
  })
})
