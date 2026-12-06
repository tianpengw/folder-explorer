import { Bug, FolderSearch, Monitor, Moon, Settings, ShieldCheck, Sun } from 'lucide-react'
import type { AppInfo, ThemePreference } from '@shared/types'
import { IconButton } from './IconButton'
import { SegmentedControl } from './SegmentedControl'

export interface TopBarProps {
  theme: ThemePreference
  appInfo: AppInfo | null
  onThemeChange: (theme: ThemePreference) => void
  onOpenSettings: () => void
  onOpenDiagnostics: () => void
}

export function TopBar({
  theme,
  appInfo,
  onThemeChange,
  onOpenSettings,
  onOpenDiagnostics
}: TopBarProps): React.JSX.Element {
  return (
    <header className="topbar">
      <div className="topbar__identity">
        <span className="topbar__mark" aria-hidden="true">
          <FolderSearch size={18} strokeWidth={1.7} />
        </span>
        <div className="topbar__titles">
          <h1 className="topbar__title">Folder Explorer</h1>
          <span className="topbar__subtitle">本地文件树浏览与预览</span>
        </div>
        <span className="badge badge--readonly">
          <ShieldCheck size={12} strokeWidth={1.9} aria-hidden="true" />
          严格只读
        </span>
      </div>

      <div className="topbar__actions">
        <span className="topbar__label">主题</span>
        <SegmentedControl
          label="主题模式"
          value={theme}
          compact
          options={[
            { value: 'system', label: '跟随系统', icon: Monitor },
            { value: 'light', label: '浅色', icon: Sun },
            { value: 'dark', label: '暗色', icon: Moon }
          ]}
          onChange={onThemeChange}
        />
        <span className="topbar__divider" aria-hidden="true" />
        <IconButton label="设置" icon={Settings} onClick={onOpenSettings} />
        <IconButton label="诊断日志（仅内存）" icon={Bug} onClick={onOpenDiagnostics} />
        {appInfo ? (
          <span className="topbar__version" title={`Electron ${appInfo.electronVersion}`}>
            v{appInfo.appVersion}
          </span>
        ) : null}
        <span className="topbar__author" title="Author by Tianpeng Wang">
          Author by Tianpeng Wang
        </span>
      </div>
    </header>
  )
}
