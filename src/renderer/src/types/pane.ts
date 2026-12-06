import type { EntryInfo, FileErrorInfo } from '@shared/types'

export type NodeLoadStatus = 'idle' | 'loading' | 'loaded' | 'error'

export interface TreeNodeState {
  entry: EntryInfo
  level: number
  children: string[] | null
  status: NodeLoadStatus
  error?: FileErrorInfo
}

export interface TreeRow {
  entry: EntryInfo
  level: number
}
