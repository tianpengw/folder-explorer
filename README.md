# Folder Explorer

严格只读的本地文件树浏览与预览工具。使用 Electron + React + TypeScript 实现，渲染进程不直接接触 Node 文件系统，所有文件访问经 `contextBridge` + IPC 白名单进入主进程，并且只使用读取类 API。

Author by **Tianpeng Wang**

![浅色工作区](docs/screenshots/light-workspace.png)

真实 Electron 窗口（含系统标题栏）：[浅色](docs/screenshots/native-window.png) · [暗色](docs/screenshots/native-window-dark.png)

独立预览窗口（可移到主窗口之外）：[detached-preview.png](docs/screenshots/detached-preview.png)

## 功能

- 工作目录文件树：名称、类型、大小、修改时间、隐藏标记、符号链接标记、权限/路径错误标记。
- 虚拟滚动，10,000 项目录只渲染可视区域；真实 Electron 实测首屏 40 个 DOM 行（330 ms），滚动后 57 个。
- 分栏：默认 1 栏、最多 4 栏；横向并排可拖拽宽度；网格固定 2 列（3–4 栏为 2×2），可拖拽列宽与行高；分栏状态互相独立。
- 每个分栏独立维护工作目录、树展开状态、显示模式、隐藏项开关、排除筛选、列显示、排序、滚动位置、前进/后退历史和搜索状态。
- 展开级数 1–10，默认自动展开到第 3 级；手动展开/折叠不改变全局 N。
- 显示模式：仅文件夹 / 文件夹和文件，默认后者。
- 排除筛选：名称或相对路径、多关键词 OR、默认大小写不敏感；排除目录会裁剪整个子树。
- 包含筛选：只显示名称/相对路径匹配的文件（文件夹保留用于导航），与排除筛选可组合使用。
- 列宽调整：名称、类型、大小、修改时间、标记列的分隔线可拖动，列宽按分栏保存，可一键重置。
- 仅名称的递归搜索：应用自身使用 Node 文件系统 API 遍历，不调用系统索引；支持进度、取消、1000 条上限、继续加载、多选批量复制。
- 全局 Pin 栏：保存绝对路径、类型、显示名、添加时间；只提供复制绝对路径；支持失效标识、移除和手动排序；点击 Pin 行本身无动作。
- 浮动预览面板：可拖动、可调整大小、可关闭、非模态，默认 16:9；标题栏的「分离」按钮可把预览变成独立子窗口，能拖动到主窗口之外；同一时间只保留一个预览。
- 文本/代码预览：UTF-8 优先，支持 UTF-16 BOM、GB18030/GBK、Big5、Shift_JIS、EUC-KR、Windows-1252 等常见编码；超过阈值截断并提示，默认 512 KB，可在设置中修改。
- 图片、PDF（翻页/缩放/适合宽度）、视频（应用内 `<video>`）预览。
- Office 只读文字预览：docx/docm、xlsx/xlsm、pptx/pptm；不执行宏，不保证版式。
- 主题：跟随系统 / 浅色 / 暗色；CSS token 全量换色，原生窗口标题栏与原生下拉框也跟随主题（Windows 深色标题栏）；Apple-inspired 桌面视觉，但使用系统字体栈、Lucide 开源线性图标与自定义 CSS token，不使用 Apple 商标、Logo、SF Symbols 或 SF Pro 字体文件。
- 可访问性：2px accent 焦点环、键盘树导航、菜单/对话框键盘支持、错误同时使用图标和文字、`prefers-reduced-motion` 生效。
- 布局、Pin、设置、分栏状态持久化；日志仅保存在主进程内存。

## 技术栈

- Electron 45 / Chromium + Node
- React 19 + TypeScript 5.9
- Vite 8 + electron-vite 6
- `@tanstack/react-virtual` 虚拟滚动
- `pdfjs-dist` PDF 渲染
- `jszip` + `fast-xml-parser` Office OOXML 文字提取
- `chardet` + `iconv-lite` 编码检测与解码
- `koffi` 调用 Windows `GetFileAttributesW` 读取 hidden 属性
- `electron-builder` 打包 Windows portable / NSIS

## 快速启动

要求：

- Node.js ≥ 22.13（开发环境使用 Node 26.13 验证）
- npm ≥ 10
- Windows 10/11 x64 是打包目标；macOS/Linux 使用系统默认窗口框架和点文件隐藏规则，源码跨平台，但未在实机打包验证
- 已在 Windows 10 19045 的真实 Electron 窗口中完成端到端验证（含 portable EXE），详见 [ACCEPTANCE.md](ACCEPTANCE.md)

```powershell
cd "C:\path\to\Folder Explorer"
npm install
npm run dev
```

首次 `npm install` 会下载 Electron 二进制，需要网络。若 Electron 下载失败，可设置镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
npm install
```

构建前端与主进程：

```powershell
npm run build
npm start          # 启动已构建版本（electron-vite preview）
```

## Windows 打包产物

已构建：

- `release/FolderExplorer-1.0.0-portable.exe` — 免安装，可直接复制到其他 Windows x64 电脑运行。
- `release/FolderExplorer-1.0.0-setup.exe` — 单用户 NSIS 安装包，`perMachine: false`、`allowElevation: false`，不要求管理员权限。

> 开源发布时请把这两个 exe 上传到 **GitHub Releases**，仓库里只保留
> `release/SHA256SUMS.txt`（exe 分别约 112 MB / 123 MB，超过 GitHub 单文件 100 MB 限制，不能直接提交）。

当前构建 SHA-256（也可查看 [release/SHA256SUMS.txt](release/SHA256SUMS.txt)）：

```text
portable  BB9E910075B7EC5F16036F43693BA2AAA2DAB9AA8098F56B91EDBD80304E1B72
installer E9BA6351D84D792D6DAADAD511C1BB3CD2A4418D8CCF00C2AA384FE014C75F9E
```

重新打包：

```powershell
npm run package:portable
npm run package:installer
# 或一次生成两个：
npm run package:win
```

### 权限说明（不需要管理员权限）

- 应用与两个安装包的可执行文件都声明 `requestedExecutionLevel = asInvoker`；免安装版的 NSIS 启动器额外显式声明 `requestExecutionLevel: "user"`。**正常运行不会触发 UAC，也不需要管理员权限。**
- 安装包是单用户安装：`perMachine: false`、`allowElevation: false`，安装到当前用户目录，只登记当前用户的卸载项。
- 应用运行时不写注册表、不安装服务、不创建计划任务、不写 `Program Files`；唯一写入是 Chromium 自身在 `%APPDATA%\folder-explorer` 的缓存与 localStorage（实测约 10 MB / 77 个文件）。
- 所有文件系统访问都是只读的，没有任何新建/删除/重命名/移动/编辑/改属性入口（见 [READONLY.md](READONLY.md)）。
- 若双击时出现「未知发布者 / Windows 已保护你的电脑」，那是**未签名**触发的 SmartScreen 提示，不是管理员权限请求；点「更多信息 → 仍要运行」即可。若出现真正的 UAC（蓝色盾牌）弹窗，说明文件被其他软件替换或篡改，请核对 [release/SHA256SUMS.txt](release/SHA256SUMS.txt)。
- 核对方法：文件属性 → 详细信息，或在 PowerShell 中 `Get-FileHash` 对比上面的 SHA-256；也可以用 Sysinternals `sigcheck -m <exe>` 查看清单里的 `requestedExecutionLevel`。
- 注意区分「权限」和「完整性标签」：如果 EXE 所在目录被标记为 Low 完整性（`icacls "<目录>"` 显示 `Low Mandatory Level`），双击会毫无反应，这**不是**权限或提权问题，而是 Windows 以低完整性运行了进程导致 Chromium 沙箱无法启动。修复见下方「已知限制」或 [ACCEPTANCE.md](ACCEPTANCE.md) 1.2。

### 写入范围（运行时 / 便携版 / 安装版）

| 场景 | 安装目录 | C 盘其它位置 | 注册表 |
| --- | --- | --- | --- |
| 应用运行时（源码） | **不写**（只读） | 仅 Chromium 用户数据 `%APPDATA%\folder-explorer`（缓存、localStorage）；日志只在内存；崩溃时由 Windows 自行写 `%LOCALAPPDATA%\CrashDumps` | **不写** |
| 便携版 `portable.exe` | **不写** | 每次启动解压到 `%TEMP%`，退出时清理；用户数据同上 | **不写** |
| NSIS 安装版 `setup.exe` | 写 `%LOCALAPPDATA%\Programs\folder-explorer`（当前用户，无需管理员） | 开始菜单快捷方式；首次安装创建桌面快捷方式；卸载程序 | 写 HKCU 两项：`Software\1414f36e-32a4-5086-9e65-cc2f95e2600e`（InstallLocation/KeepShortcuts 等）与 `Software\Microsoft\Windows\CurrentVersion\Uninstall\1414f36e-32a4-5086-9e65-cc2f95e2600e`（「应用和功能」卸载信息）；卸载时删除 |

补充说明：

- **没有任何 HKLM 写入**，没有服务、计划任务、文件关联或 URL 协议注册；安装版的注册表项全部在 HKCU（当前用户）。
- 如果要求「零注册表、零安装目录」，只分发**便携版**即可；安装版写 HKCU 卸载项是 Windows「应用和功能」显示/卸载该应用所必需的。
- 用户数据目录可以用 `--user-data-dir=<路径>` 重定向；删除 `%APPDATA%\folder-explorer` 会同时清掉主题、Pin 与布局（卸载默认保留该目录，`deleteAppDataOnUninstall` 当前为 `false`）。
- 如果不想让安装版创建桌面快捷方式，可在 `package.json` 的 `build` 里设置 `"createDesktopShortcut": false` 后重新打包（本轮未改）。

## 使用方式

1. 启动后点击「选择文件夹」，或在地址栏右侧点击编辑按钮输入绝对路径。
2. 每个分栏顶部可切换显示模式、展开级数、隐藏项、筛选、搜索和列设置。
3. 筛选按钮同时提供「包含」与「排除」两行关键词：包含只显示匹配的文件，文件夹保留用于导航；两者可组合，大小写开关共用。
4. 拖动表头列分隔线可调整名称/类型/大小/修改时间/标记列宽；列设置弹层里可一键「重置列宽」。
5. 网格布局固定 2 列（3–4 栏为 2×2），拖动列/行分隔线调整列宽与行高；横向并排模式拖动分隔线调整宽度。
6. 点击树条目的眼睛按钮预览；点击 Pin 按钮加入全局 Pin。
7. 搜索只匹配名称。默认结果上限 1000 条，达到后可「继续加载」。
8. Pin 行右侧的复制按钮只复制绝对路径；点击 Pin 行本身不会改变任何分栏。
9. 主题、阈值、日志分别位于顶部工具栏的设置和诊断按钮。
10. 预览标题栏的「分离」按钮会把预览变成独立窗口，可以拖到主窗口之外（例如并排看两个区域）。

## 快捷键

| 快捷键 | 动作 |
| --- | --- |
| `↑` / `↓` / `Home` / `End` | 树中移动选中行 |
| `→` / `←` | 展开、折叠，或移动到父级 |
| `Enter` | 预览文件 / 切换文件夹 |
| `Space` | 多选当前行 |
| `Ctrl/Cmd + A` | 全选当前树的可见行 |
| `Ctrl/Cmd + C` | 复制选中路径 |
| `Ctrl/Cmd + Shift + C` | 复制选中项的父目录 |
| `P` | Pin / 取消 Pin 当前行 |
| `Ctrl/Cmd + F` | 打开当前分栏名称搜索 |
| `Alt + ←` / `Alt + →` | 后退 / 前进 |
| `F5` | 刷新当前分栏 |
| `Esc` | 关闭预览、菜单、Popover 或对话框 |
| `Ctrl/Cmd + ,` | 打开设置 |

树行内的预览/Pin 按钮不进入 Tab 序列，键盘用户使用 `Enter` 预览、`P` Pin，通过右键菜单或 `Shift+F10` 访问复制/定位操作。

## 持久化与只读边界

- 布局、Pin、主题、预览阈值、每栏状态写入渲染进程的 `localStorage`（键：`fe.workspace.v1`、`fe.pane.v1.<id>`）。
- 主进程日志只存在内存环形缓冲区（最多 600 条），重启清空。
- 应用代码不调用任何写文件 API；详见 [READONLY.md](READONLY.md)。
- **运行时不访问网络**：应用代码没有网络请求；主进程禁用拼写检查，并把 Chromium 词典下载地址指向本地死端口（`127.0.0.1:9`），避免 Electron 默认从 Google CDN 拉取 Hunspell 词典。实测启动 60 秒无任何出站连接。构建/打包阶段下载 Electron/NSIS 二进制属于开发机行为，与最终用户运行无关。
- Chromium/Electron 自身会维护应用配置目录与缓存（`%APPDATA%\folder-explorer`，可用 `--user-data-dir` 重定向），这不是应用对用户目录的写入，也不包含工作目录文件内容。

## 测试

```powershell
npm run typecheck
npm test
npm run test:e2e   # 真实 Electron 端到端（需要桌面会话与已构建的 out/）
```

测试覆盖：

- 编码检测：UTF-8、UTF-16、GB18030、GBK、Big5、Shift_JIS、EUC-KR、Windows-1252、超大文本截断、二进制拒绝。
- Office：docx 段落和表格顺序、xlsx 工作表/单元格/公式、pptx 幻灯片顺序、宏文件提示、旧格式、加密容器、损坏文件。
- 文件系统：10,000 项目录列表、6 层目录、错误路径、Pin 状态、Windows hidden 属性。
- 搜索：1000 条上限与继续加载、取消、大小写不敏感。
- 过滤与排序、面包屑路径。

`npm run test:e2e` 会启动真实 Electron 进程（真实 sandbox，不传 `--no-sandbox`），通过 DevTools Protocol 验证预加载桥、IPC、`peek-media:` 的 Range 语义，以及一次「地址栏导航 → 树渲染 → 打开预览」的完整 UI 流程（18 项断言）。真实窗口中的其余交互（分栏、Pin、搜索、拖动/缩放、主题、10,000 项滚动、原生目录选择器、打包 EXE）见 [ACCEPTANCE.md](ACCEPTANCE.md) 第 3 节。

## 已知限制

- Office 只做文字提取；不保证版式、字体、图片、图表、动画、备注、嵌入对象或宏。旧版 `.doc/.xls/.ppt` 提示“暂不支持文字预览”；加密 OOXML 提示无法预览。
- 大 Office 文件有安全上限（单文件、单 XML 条目、段落/行/单元格/幻灯片数量），超出会截断并提示。
- PDF 由 PDF.js 渲染；受密码保护的 PDF 在无密码输入机制下会显示失败提示。非嵌入 CJK 字体可能使用系统字体替代。
- 视频是否可播放取决于 Chromium 支持的编码/容器；不支持时显示明确提示，不调用系统默认播放器。
- 搜索只匹配名称，不读取内容，不调用 Windows Search/Everything/系统索引；不递归符号链接目录；搜索结果只提供复制自身路径/父目录路径。
- 搜索受隐藏项开关影响；不受树的包含/排除筛选和“仅文件夹”显示模式影响。这一行为在搜索面板中明确说明范围。
- 独立预览窗口是主窗口的子窗口：始终位于主窗口之上，可移到主窗口外（包括其他显示器），主窗口关闭时一并关闭。
- 默认同一时间只保留一个预览面板，打开新文件替换当前内容。
- 无文件变更监听；使用刷新按钮（F5）。
- 网络盘慢、文件被占用、超长路径、Unicode 路径均做了明确错误/超时之外的常规处理；文件系统 API 本身没有统一超时参数，慢网盘会表现为较长加载状态。
- 无代码签名。
- 如果应用被放在带 **Low 完整性标签**的目录里（某些 AI 编码沙箱会给工作区加这个标签），Windows 会以低完整性运行它：Chromium 沙箱无法初始化、应用会静默退出，`%APPDATA%` 写入也会被拒绝。这是目录属性问题，不是应用缺陷。用 `icacls "<目录>"` 检查是否出现 `Low Mandatory Level`；修复命令：`icacls "<目录>" /setintegritylevel "(OI)(CI)Medium" /T`。详见 [ACCEPTANCE.md](ACCEPTANCE.md) 1.2。
- 「在系统文件管理器中显示」已实测：资源管理器会打开所在目录并选中该文件（低完整性环境下会表现为什么都不发生，原因同上）。

## 文档

- [只读实现说明](READONLY.md)
- [Office 预览技术方案与限制](OFFICE_PREVIEW.md)
- [验收自查清单](ACCEPTANCE.md)
- [安全策略与漏洞报告](SECURITY.md)
- [贡献指南](CONTRIBUTING.md)
- [第三方许可证](THIRD_PARTY_NOTICES.md)

## 项目结构

```text
src/
  main/                 Electron 主进程、只读 FS、搜索、媒体协议、Office 解析
  preload/              contextBridge 白名单 API
  renderer/             React UI、主题 token、树、预览、搜索、Pin
  shared/               主进程/预加载/渲染进程共享的可序列化类型与 IPC 通道
test/                   单元测试、只读测试夹具
test/e2e/               真实 Electron + CDP 端到端冒烟测试
docs/screenshots/       界面截图
build/                  应用图标
release/                Windows portable / NSIS 产物
```

## 作者

Author by **Tianpeng Wang**

## 许可证

MIT © 2026 Tianpeng Wang。第三方依赖遵循各自许可证。
