const dateTimeFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
})

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
})

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB', 'PB']
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${value.toFixed(digits)} ${units[unit]}`
}

export function formatModified(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—'
  try {
    return dateTimeFormatter.format(new Date(ms))
  } catch {
    return '—'
  }
}

export function formatDate(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—'
  try {
    return dateFormatter.format(new Date(ms))
  } catch {
    return '—'
  }
}

export function formatRelative(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—'
  const delta = Date.now() - ms
  if (delta < 60_000) return '刚刚'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`
  if (delta < 30 * 86_400_000) return `${Math.floor(delta / 86_400_000)} 天前`
  return formatDate(ms)
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  if (ms < 1000) return `${Math.round(ms)} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} 秒`
  return `${Math.floor(ms / 60_000)} 分 ${Math.round((ms % 60_000) / 1000)} 秒`
}

export function pathBaseName(input: string): string {
  if (!input) return ''
  const normalized = input.replace(/[\\/]+$/, '')
  const index = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  const base = normalized.slice(index + 1)
  return base || normalized || input
}

export function parentPathOf(input: string): string {
  if (!input) return ''
  const normalized = input.replace(/[\\/]+$/, '')
  const index = Math.max(normalized.lastIndexOf('\\'), normalized.lastIndexOf('/'))
  if (index < 0) return normalized
  if (index === 0) return normalized.slice(0, 1)
  const parent = normalized.slice(0, index)
  if (/^[a-zA-Z]:$/.test(parent)) return `${parent}\\`
  return parent || normalized
}

export interface BreadcrumbSegment {
  label: string
  path: string
}

export function breadcrumbSegments(input: string, platform: string): BreadcrumbSegment[] {
  if (!input) return []
  if (platform === 'win32') {
    const normalized = input.replace(/\//g, '\\')
    const segments: BreadcrumbSegment[] = []
    const unc = /^\\\\([^\\]+)\\([^\\]+)(.*)$/.exec(normalized)
    if (unc) {
      const root = `\\\\${unc[1]}\\${unc[2]}`
      segments.push({ label: `${unc[1]}\\${unc[2]}`, path: root })
      const rest = unc[3].replace(/^\\+/, '')
      let current = root
      if (rest) {
        for (const part of rest.split('\\')) {
          if (!part) continue
          current = `${current}\\${part}`
          segments.push({ label: part, path: current })
        }
      }
      return segments
    }
    const drive = /^([a-zA-Z]:)(.*)$/.exec(normalized)
    if (drive) {
      const root = `${drive[1]}\\`
      segments.push({ label: drive[1], path: root })
      const rest = drive[2].replace(/^\\+/, '')
      let current = root
      if (rest) {
        for (const part of rest.split('\\')) {
          if (!part) continue
          current = `${current}${current.endsWith('\\') ? '' : '\\'}${part}`
          segments.push({ label: part, path: current })
        }
      }
      return segments
    }
    const genericSegments: BreadcrumbSegment[] = []
    let genericCurrent = ''
    for (const part of normalized.split('\\')) {
      if (!part) continue
      genericCurrent = genericCurrent ? `${genericCurrent}\\${part}` : part
      genericSegments.push({ label: part, path: genericCurrent })
    }
    return genericSegments
  }

  const segments: BreadcrumbSegment[] = [{ label: '/', path: '/' }]
  let current = ''
  for (const part of input.split('/')) {
    if (!part) continue
    current = `${current}/${part}`
    segments.push({ label: part, path: current })
  }
  return segments
}

export function isLikelyAbsolute(input: string, platform: string): boolean {
  if (!input) return false
  if (platform === 'win32') {
    return /^[a-zA-Z]:[\\/]/.test(input) || /^\\\\[^\\]+\\[^\\]+/.test(input)
  }
  return input.startsWith('/')
}

export function truncateMiddle(input: string, maxLength: number): string {
  if (input.length <= maxLength) return input
  if (maxLength <= 3) return input.slice(0, maxLength)
  const side = Math.floor((maxLength - 1) / 2)
  return `${input.slice(0, side)}…${input.slice(input.length - side)}`
}

export function countLabel(count: number, unit: string): string {
  return `${count.toLocaleString('zh-CN')} ${unit}`
}
