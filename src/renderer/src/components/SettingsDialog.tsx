import { Monitor, Moon, ShieldCheck, Sun } from 'lucide-react'
import type { AppInfo, ThemePreference } from '@shared/types'
import { Modal } from './Modal'
import { SegmentedControl } from './SegmentedControl'

export interface SettingsDialogProps {
  open: boolean
  onClose: () => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
  previewMaxBytes: number
  onPreviewMaxBytesChange: (bytes: number) => void
  appInfo: AppInfo | null
}

const PREVIEW_OPTIONS = [64, 128, 256, 512, 1024, 2048, 4096]

export function SettingsDialog({
  open,
  onClose,
  theme,
  onThemeChange,
  previewMaxBytes,
  onPreviewMaxBytesChange,
  appInfo
}: SettingsDialogProps): React.JSX.Element {
  const previewKb = Math.round(previewMaxBytes / 1024)

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="设置"
      footer={
        <button type="button" className="button button--primary" onClick={onClose}>
          完成
        </button>
      }
      className="settings-modal"
    >
      <section className="settings-section">
        <h3>外观</h3>
        <p className="settings-section__hint">默认跟随系统；所有颜色来自主题 token。</p>
        <SegmentedControl
          label="主题模式"
          value={theme}
          options={[
            { value: 'system', label: '跟随系统', icon: Monitor },
            { value: 'light', label: '浅色', icon: Sun },
            { value: 'dark', label: '暗色', icon: Moon }
          ]}
          onChange={onThemeChange}
        />
      </section>

      <section className="settings-section">
        <h3>文本预览</h3>
        <label className="settings-field">
          <span>超过阈值时只显示前 N KB</span>
          <select
            className="select-control"
            value={String(previewKb)}
            onChange={(event) => onPreviewMaxBytesChange(Number(event.target.value) * 1024)}
          >
            {PREVIEW_OPTIONS.map((kb) => (
              <option key={kb} value={kb}>
                {kb} KB
              </option>
            ))}
          </select>
        </label>
        <p className="settings-section__hint">
          默认 512 KB。截断只影响预览，不会修改原文件。Office 文字预览另有大小与内容上限。
        </p>
      </section>

      <section className="settings-section">
        <h3>
          <ShieldCheck size={15} strokeWidth={1.9} aria-hidden="true" />
          只读边界
        </h3>
        <ul className="settings-list">
          <li>不提供新建、删除、重命名、移动、复制到、编辑、保存或修改属性的入口。</li>
          <li>主进程只使用读取类 API；不写用户文件，不改变权限。</li>
          <li>唯一外部系统调用是“在系统文件管理器中显示”，仅定位并选中。</li>
          <li>
            布局、Pin、分栏设置与主题仅保存在本机 Chromium localStorage；主进程日志仅存于内存。
          </li>
        </ul>
      </section>

      <section className="settings-section">
        <h3>键盘快捷键</h3>
        <dl className="shortcut-list">
          <div>
            <dt>↑ / ↓ / Home / End</dt>
            <dd>移动树选中行</dd>
          </div>
          <div>
            <dt>→ / ←</dt>
            <dd>展开、折叠或移动到父级</dd>
          </div>
          <div>
            <dt>Enter</dt>
            <dd>预览文件或切换文件夹</dd>
          </div>
          <div>
            <dt>Ctrl/Cmd + F</dt>
            <dd>打开当前分栏的名称搜索</dd>
          </div>
          <div>
            <dt>Ctrl/Cmd + C</dt>
            <dd>复制选中路径</dd>
          </div>
          <div>
            <dt>Ctrl/Cmd + Shift + C</dt>
            <dd>复制选中项的父目录</dd>
          </div>
          <div>
            <dt>P</dt>
            <dd>Pin / 取消 Pin 当前行</dd>
          </div>
          <div>
            <dt>Alt + ← / →</dt>
            <dd>后退 / 前进</dd>
          </div>
          <div>
            <dt>F5</dt>
            <dd>刷新当前分栏</dd>
          </div>
          <div>
            <dt>Esc</dt>
            <dd>关闭预览、菜单或对话框</dd>
          </div>
        </dl>
      </section>

      <section className="settings-section settings-section--about">
        <span>Folder Explorer {appInfo ? `v${appInfo.appVersion}` : ''}</span>
        <span>{appInfo ? `Electron ${appInfo.electronVersion} · ${appInfo.platform}` : ''}</span>
        <span className="settings-about__author">Author by Tianpeng Wang</span>
      </section>
    </Modal>
  )
}
