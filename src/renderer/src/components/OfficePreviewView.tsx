import { AlertTriangle, FileSpreadsheet, FileText, Presentation } from 'lucide-react'
import type { OfficeSection, OfficeType } from '@shared/types'
import { formatBytes } from '../lib/format'

export interface OfficePreviewViewProps {
  officeType: OfficeType
  sections: readonly OfficeSection[]
  warnings: readonly string[]
  truncated: boolean
  totalBytes: number
}

const OFFICE_LABELS: Record<OfficeType, string> = {
  docx: 'Word 文档',
  xlsx: 'Excel 工作簿',
  pptx: 'PowerPoint 演示文稿'
}

const OFFICE_ICONS = {
  docx: FileText,
  xlsx: FileSpreadsheet,
  pptx: Presentation
} as const

export function OfficePreviewView({
  officeType,
  sections,
  warnings,
  truncated,
  totalBytes
}: OfficePreviewViewProps): React.JSX.Element {
  const Icon = OFFICE_ICONS[officeType]
  return (
    <div className="office-preview">
      <div className="office-preview__meta">
        <span className="badge badge--muted">
          <Icon size={12} strokeWidth={1.8} aria-hidden="true" />
          {OFFICE_LABELS[officeType]}
        </span>
        <span>只读文字提取</span>
        <span>{formatBytes(totalBytes)}</span>
        {truncated ? <span className="badge badge--warning">已截断</span> : null}
      </div>

      {warnings.length > 0 ? (
        <div className="notice notice--warning" role="note">
          <AlertTriangle size={15} strokeWidth={1.9} aria-hidden="true" />
          <div>
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        </div>
      ) : null}

      <div className="office-preview__content">
        {sections.map((section, sectionIndex) => (
          <section className="office-section" key={section.id}>
            <div className="office-section__header">
              <h3>{section.label}</h3>
              <span>{sectionIndex + 1} / {sections.length}</span>
            </div>
            {section.note ? <p className="office-section__note">{section.note}</p> : null}
            {section.blocks.map((block, blockIndex) => {
              if (block.type === 'paragraph') {
                return (
                  <p className="office-paragraph" key={`${section.id}-p-${blockIndex}`}>
                    {block.text}
                  </p>
                )
              }
              return (
                <div className="office-table-wrap" key={`${section.id}-t-${blockIndex}`}>
                  <table className="office-table">
                    <tbody>
                      {block.rows.map((row, rowIndex) => (
                        <tr key={`${section.id}-${blockIndex}-r-${rowIndex}`}>
                          {row.map((cell, cellIndex) => (
                            <td key={`${section.id}-${blockIndex}-r-${rowIndex}-c-${cellIndex}`}>
                              {cell || '\u00a0'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            })}
            {section.blocks.length === 0 ? (
              <p className="office-section__empty">没有可显示的文字内容。</p>
            ) : null}
          </section>
        ))}
      </div>
    </div>
  )
}
