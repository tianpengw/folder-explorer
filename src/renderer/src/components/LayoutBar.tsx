import { Columns2, LayoutGrid, Plus } from 'lucide-react'
import type { PaneLayout } from '@shared/types'
import { IconButton } from './IconButton'
import { SegmentedControl } from './SegmentedControl'

export interface LayoutBarProps {
  layout: PaneLayout
  paneCount: number
  maxPanes: number
  onLayoutChange: (layout: PaneLayout) => void
  onAddPane: () => void
}

export function LayoutBar({
  layout,
  paneCount,
  maxPanes,
  onLayoutChange,
  onAddPane
}: LayoutBarProps): React.JSX.Element {
  return (
    <div className="layout-bar">
      <div className="layout-bar__left">
        <span className="layout-bar__title">工作区</span>
        <SegmentedControl
          label="分栏布局"
          value={layout}
          options={[
            { value: 'columns', label: '横向并排', icon: Columns2 },
            { value: 'grid', label: '网格平铺', icon: LayoutGrid }
          ]}
          onChange={onLayoutChange}
        />
        <span className="layout-bar__count">
          {paneCount} / {maxPanes} 栏
        </span>
        <IconButton
          label={paneCount >= maxPanes ? '已达到最多 4 栏' : '新建分栏'}
          icon={Plus}
          size="sm"
          onClick={onAddPane}
          disabled={paneCount >= maxPanes}
        />
      </div>
      <span className="layout-bar__hint">
        {layout === 'columns'
          ? '拖动分隔线调整宽度；各分栏状态互相独立'
          : '网格自动换行，最多 4 栏'}
      </span>
    </div>
  )
}
