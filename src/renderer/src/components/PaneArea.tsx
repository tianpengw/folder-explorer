import {
  Fragment,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode
} from 'react'
import type { PaneLayout } from '@shared/types'

export interface PaneAreaProps {
  layout: PaneLayout
  paneIds: readonly string[]
  widths: readonly number[]
  gridWidths: readonly number[]
  gridHeights: readonly number[]
  panes: readonly ReactNode[]
  onWidthsChange: (widths: number[]) => void
  onGridWidthsChange: (widths: number[]) => void
  onGridHeightsChange: (heights: number[]) => void
}

interface DragState {
  index: number
  startX: number
  containerWidth: number
  startWidths: number[]
}

interface GridDragState {
  axis: 'columns' | 'rows'
  start: number
  startSizes: [number, number]
  containerSize: number
}

const MIN_GRID_PERCENT = 18

function normalizePair(value: readonly number[]): [number, number] {
  if (value.length === 2 && value[0] > 0 && value[1] > 0) {
    const sum = value[0] + value[1]
    return [(value[0] / sum) * 100, (value[1] / sum) * 100]
  }
  return [50, 50]
}

export function PaneArea({
  layout,
  paneIds,
  widths,
  gridWidths,
  gridHeights,
  panes,
  onWidthsChange,
  onGridWidthsChange,
  onGridHeightsChange
}: PaneAreaProps): React.JSX.Element {
  const containerRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<DragState | null>(null)
  const gridDragRef = useRef<GridDragState | null>(null)
  const [dragging, setDragging] = useState(false)
  const [gridDragging, setGridDragging] = useState<'columns' | 'rows' | null>(null)

  const normalizedWidths =
    widths.length === paneIds.length && widths.every((width) => Number.isFinite(width) && width > 0)
      ? widths
      : paneIds.map(() => 100 / Math.max(1, paneIds.length))

  useEffect(() => {
    if (!dragging) return
    document.body.classList.add('is-resizing-columns')
    const onPointerMove = (event: PointerEvent): void => {
      const drag = dragRef.current
      if (!drag) return
      const deltaPercent = ((event.clientX - drag.startX) / drag.containerWidth) * 100
      const pairSum = drag.startWidths[drag.index] + drag.startWidths[drag.index + 1]
      const minPercent = Math.min(38, (180 / drag.containerWidth) * 100)
      const left = Math.max(
        minPercent,
        Math.min(pairSum - minPercent, drag.startWidths[drag.index] + deltaPercent)
      )
      const next = drag.startWidths.slice()
      next[drag.index] = left
      next[drag.index + 1] = pairSum - left
      const total = next.reduce((sum, width) => sum + width, 0)
      onWidthsChange(next.map((width) => (width / total) * 100))
    }
    const stop = (): void => {
      dragRef.current = null
      setDragging(false)
      document.body.classList.remove('is-resizing-columns')
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('is-resizing-columns')
    }
  }, [dragging, onWidthsChange])

  useEffect(() => {
    if (!gridDragging) return
    document.body.classList.add(
      gridDragging === 'columns' ? 'is-resizing-columns' : 'is-resizing-rows'
    )
    const onPointerMove = (event: PointerEvent): void => {
      const drag = gridDragRef.current
      if (!drag) return
      const position = drag.axis === 'columns' ? event.clientX : event.clientY
      const deltaPercent = ((position - drag.start) / drag.containerSize) * 100
      const first = Math.max(
        MIN_GRID_PERCENT,
        Math.min(100 - MIN_GRID_PERCENT, drag.startSizes[0] + deltaPercent)
      )
      const next: [number, number] = [first, 100 - first]
      if (drag.axis === 'columns') onGridWidthsChange(next)
      else onGridHeightsChange(next)
    }
    const stop = (): void => {
      gridDragRef.current = null
      setGridDragging(null)
    }
    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
      document.body.classList.remove('is-resizing-columns', 'is-resizing-rows')
    }
  }, [gridDragging, onGridWidthsChange, onGridHeightsChange])

  const beginDrag =
    (index: number) =>
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.button !== 0) return
      const container = containerRef.current
      if (!container) return
      event.preventDefault()
      dragRef.current = {
        index,
        startX: event.clientX,
        containerWidth: container.getBoundingClientRect().width,
        startWidths: normalizedWidths.slice()
      }
      setDragging(true)
    }

  const beginGridDrag =
    (axis: 'columns' | 'rows') =>
    (event: ReactPointerEvent<HTMLDivElement>): void => {
      if (event.button !== 0) return
      const container = containerRef.current
      if (!container) return
      event.preventDefault()
      const rect = container.getBoundingClientRect()
      const sizes =
        axis === 'columns'
          ? normalizePair(gridWidths)
          : normalizePair(gridHeights)
      gridDragRef.current = {
        axis,
        start: axis === 'columns' ? event.clientX : event.clientY,
        startSizes: sizes,
        containerSize: axis === 'columns' ? rect.width : rect.height
      }
      setGridDragging(axis)
    }

  const nudge = (index: number, direction: -1 | 1): void => {
    const next = normalizedWidths.slice()
    const pairSum = next[index] + next[index + 1]
    const delta = direction * 2
    const left = Math.max(10, Math.min(pairSum - 10, next[index] + delta))
    next[index] = left
    next[index + 1] = pairSum - left
    const total = next.reduce((sum, width) => sum + width, 0)
    onWidthsChange(next.map((width) => (width / total) * 100))
  }

  const onSplitterKeyDown =
    (index: number) =>
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault()
        nudge(index, -1)
      } else if (event.key === 'ArrowRight') {
        event.preventDefault()
        nudge(index, 1)
      }
    }

  const nudgeGrid = (axis: 'columns' | 'rows', direction: -1 | 1): void => {
    const sizes = normalizePair(axis === 'columns' ? gridWidths : gridHeights)
    const first = Math.max(
      MIN_GRID_PERCENT,
      Math.min(100 - MIN_GRID_PERCENT, sizes[0] + direction * 2)
    )
    const next: [number, number] = [first, 100 - first]
    if (axis === 'columns') onGridWidthsChange(next)
    else onGridHeightsChange(next)
  }

  const onGridSplitterKeyDown =
    (axis: 'columns' | 'rows') =>
    (event: ReactKeyboardEvent<HTMLDivElement>): void => {
      const backKey = axis === 'columns' ? 'ArrowLeft' : 'ArrowUp'
      const forwardKey = axis === 'columns' ? 'ArrowRight' : 'ArrowDown'
      if (event.key === backKey) {
        event.preventDefault()
        nudgeGrid(axis, -1)
      } else if (event.key === forwardKey) {
        event.preventDefault()
        nudgeGrid(axis, 1)
      }
    }

  if (layout === 'grid') {
    const count = paneIds.length
    const columnCount = count >= 2 ? 2 : 1
    const rowCount = count >= 3 ? 2 : 1
    const [firstWidth, secondWidth] = normalizePair(gridWidths)
    const [firstHeight, secondHeight] = normalizePair(gridHeights)
    const gridStyle = {
      gridTemplateColumns: columnCount === 2 ? `${firstWidth}% ${secondWidth}%` : '100%',
      gridTemplateRows: rowCount === 2 ? `${firstHeight}% ${secondHeight}%` : '100%'
    }

    return (
      <div className="pane-area pane-area--grid" ref={containerRef} style={gridStyle}>
        {paneIds.map((id, index) => (
          <div
            className="pane-grid-slot"
            key={id}
            style={count === 3 && index === 2 ? { gridColumn: '1 / -1' } : undefined}
          >
            {panes[index] ?? null}
          </div>
        ))}

        {columnCount === 2 ? (
          <div
            className={`grid-splitter grid-splitter--v${gridDragging === 'columns' ? ' is-dragging' : ''}`}
            style={{ left: `${firstWidth}%`, height: rowCount === 2 ? `${firstHeight}%` : '100%' }}
            role="separator"
            aria-orientation="vertical"
            aria-label="调整网格左右两列的宽度"
            aria-valuemin={MIN_GRID_PERCENT}
            aria-valuemax={100 - MIN_GRID_PERCENT}
            aria-valuenow={Math.round(firstWidth)}
            tabIndex={0}
            onPointerDown={beginGridDrag('columns')}
            onKeyDown={onGridSplitterKeyDown('columns')}
          >
            <span className="pane-splitter__line" aria-hidden="true" />
          </div>
        ) : null}

        {rowCount === 2 ? (
          <div
            className={`grid-splitter grid-splitter--h${gridDragging === 'rows' ? ' is-dragging' : ''}`}
            style={{ top: `${firstHeight}%` }}
            role="separator"
            aria-orientation="horizontal"
            aria-label="调整网格上下两行的高度"
            aria-valuemin={MIN_GRID_PERCENT}
            aria-valuemax={100 - MIN_GRID_PERCENT}
            aria-valuenow={Math.round(firstHeight)}
            tabIndex={0}
            onPointerDown={beginGridDrag('rows')}
            onKeyDown={onGridSplitterKeyDown('rows')}
          >
            <span className="pane-splitter__line" aria-hidden="true" />
          </div>
        ) : null}
      </div>
    )
  }

  return (
    <div className="pane-area pane-area--columns" ref={containerRef}>
      {paneIds.map((id, index) => (
        <Fragment key={id}>
          <div
            className="pane-column-slot"
            style={{
              flexGrow: normalizedWidths[index] ?? 1,
              flexBasis: 0
            }}
          >
            {panes[index] ?? null}
          </div>
          {index < paneIds.length - 1 ? (
            <div
              className={`pane-splitter${dragging ? ' is-dragging' : ''}`}
              role="separator"
              aria-orientation="vertical"
              aria-label={`调整分栏 ${index + 1} 与 ${index + 2} 的宽度`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(normalizedWidths[index] ?? 0)}
              tabIndex={0}
              onPointerDown={beginDrag(index)}
              onKeyDown={onSplitterKeyDown(index)}
            >
              <span className="pane-splitter__line" aria-hidden="true" />
            </div>
          ) : null}
        </Fragment>
      ))}
    </div>
  )
}
