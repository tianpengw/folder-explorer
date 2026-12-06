# Folder Explorer 交接文件

> 生成时间：2026-12-06 15:35（Asia/Shanghai）
> 项目路径：`C:\path\to\Folder Explorer`
> 当前状态：**功能完整、真实 Electron 验证通过并已打包。第七轮按测试反馈实现了包含筛选、固定 2×2 网格与行列拖拽、列宽拖拽、焦点圆角修复、预览默认 16:9 与可分离独立窗口；40 单元测试 + 18 项真实 sandbox E2E 通过。剩余仅普通桌面双击确认与 NSIS 安装/卸载。**

---

## 1. 一句话交接

不要再怀疑「宿主能不能启动 Electron」——能，而且**不需要 `--no-sandbox`**。之前的异常（启动即崩溃、单实例锁失败、资源管理器定位不弹出）都来自工作区目录的 **Low 完整性标签**，已提升为 Medium 并验证。应用是严格只读的；下一步只做普通桌面上的人工确认，不要重写应用、不要扩大功能范围。

---

## 2. 打开项目后先读什么

| 文件 | 作用 |
| --- | --- |
| [README.md](README.md) | 启动、功能、快捷键、写入范围、打包、已知限制 |
| [ACCEPTANCE.md](ACCEPTANCE.md) | 验收矩阵、环境限制、真实 Electron 检查、人工复验步骤 |
| [READONLY.md](READONLY.md) | 全部文件系统调用、只读边界、代码审计命令 |
| [OFFICE_PREVIEW.md](OFFICE_PREVIEW.md) | Office 文字提取方案、上限、限制 |
| [package.json](package.json) | 依赖、脚本（含 `test:e2e`）、electron-builder 配置 |
| [test/e2e/smoke.mjs](test/e2e/smoke.mjs) | 真实 Electron + CDP 端到端冒烟测试 |
| [src/](src) | 应用源码 |
| [docs/screenshots/](docs/screenshots) | 14 张真实截图 |

---

## 3. 环境真相与历次修复

### 3.1 「双击打不开 / 启动即崩溃」的真正原因

**工作区目录带 Low 完整性标签**（`icacls` 显示 `Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)`）。目录内 EXE 继承该标签，Windows 会把进程完整性限制为映像文件的标签，于是 Electron 以 Low 完整性运行：

1. Chromium sandbox 初始化失败 → `EXCEPTION_BREAKPOINT`（0x80000003），JS 尚未执行；
2. 写 `%APPDATA%` 被 no-write-up 拒绝 → 单实例锁失败，应用静默退出；
3. `shell.showItemInFolder` 变成 no-op。

**已修复**：工作区、`release/`、`node_modules/electron/dist/` 提升为 Medium，新文件继承 Medium。现在 portable 无参数启动、资源管理器定位均正常。

复发时执行：

```powershell
icacls "C:\path\to\Folder Explorer" /setintegritylevel "(OI)(CI)Medium" /T
icacls "C:\path\to\Folder Explorer\release" /setintegritylevel "(OI)(CI)Medium" /T
icacls "C:\path\to\Folder Explorer\node_modules\electron\dist" /setintegritylevel "(OI)(CI)Medium" /T
```

### 3.2 根节点折叠修复

`src/renderer/src/components/Pane.tsx`：`navigateTo` / `goBack` / `goForward` 切换根路径时，把新根从 `collapsedPaths` 移除。修复「折叠过的目录设为根后树只剩一行」。

### 3.3 真实 Electron E2E

`npm run test:e2e`（[test/e2e/smoke.mjs](test/e2e/smoke.mjs)）：启动真实 Electron（真实 sandbox，不传 `--no-sandbox`），经 CDP 执行 18 项断言；启动前检查工作区完整性标签并给出修复命令。使用独立 profile `test/e2e/.profile`（已 gitignore）。

### 3.4 第二轮：权限与外观

- `build.win.requestedExecutionLevel = "asInvoker"`、`build.portable.requestExecutionLevel = "user"`；NSIS `perMachine:false` + `allowElevation:false`。三个 PE 均无 `requireAdministrator`。
- 树展开箭头从被默认内边距压扁的 4×14 修成 20×20 命中区 + 16×16 图标。
- 暗色原生标题栏：IPC `window:set-theme-source` → `nativeTheme.themeSource`，渲染层随主题调用。
- 展开级数下拉框深色配色；整体圆角 token 8/12/18 + pill/圆形控件。

### 3.5 写入范围（已审计）

- **应用运行时**：不写安装目录、不写注册表；源码写文件 API 命中 0。唯一磁盘写入是 Chromium 用户数据 `%APPDATA%\folder-explorer`（约 10 MB），日志只在内存。
- **便携版**：不写注册表/安装目录；`%TEMP%` 解压后清理。
- **安装版**：写 `%LOCALAPPDATA%\Programs\folder-explorer`、快捷方式，以及 HKCU 两项（`Software\1414f36e-...`、`...\Uninstall\1414f36e-...`），卸载时删除；无 HKLM、服务、计划任务、文件关联/协议。

### 3.6 第七轮：交互增强（2026-12-06 下午）

| 需求 | 实现 |
| --- | --- |
| 包含筛选 | `PanePersistedState.includeText`；`filters.ts` 增加包含逻辑（只过滤文件，文件夹保留用于导航）；工具栏筛选面板改为「包含/排除」两行，共用大小写开关 |
| 网格固定 2×2 | `PaneArea` 显式 `grid-template-columns/rows`（3–4 栏 2×2；3 栏最后一行跨两列），修复最大化时 auto-fit 变成 4 列的问题 |
| 分栏调宽/调高 | 网格模式新增竖向/横向 splitter，百分比持久化到 `gridWidths` / `gridHeights` |
| 列宽可调 | `ColumnWidths`（名称可弹性或固定，其余像素）持久化到每栏；表头分隔线拖动调整，列设置里有「重置列宽」 |
| 焦点圆角 | 地址栏输入框、展开级数、筛选、搜索输入 `outline:none`，由圆角容器用 box-shadow 画焦点环 |
| 预览比例 | 默认 1120×630（16:9），按窗口边界收缩 |
| 预览移到窗口外 | 标题栏「分离」按钮 → 主进程创建无边框子窗口（`parent` + `skipTaskbar`），可拖到主窗口外；同一时间一个；主题跟随；关闭/主窗口关闭即回收 |
| 界面署名 | 顶栏右侧与设置「关于」区显示 `Author by Tianpeng Wang`；`package.json` author/copyright、LICENSE、exe 元数据同步为 Tianpeng Wang |

截图：[filter-panel.png](docs/screenshots/filter-panel.png)、[detached-preview.png](docs/screenshots/detached-preview.png)、[four-pane-grid.png](docs/screenshots/four-pane-grid.png)。

### 3.7 网络行为与合规检查

- **运行时零出站**：应用代码没有网络 API。Chromium 默认的拼写检查会从 `redirector.gvt1.com` 下载 Hunspell 词典（本轮用 net-log 抓到），现已通过 `session.setSpellCheckerEnabled(false)` + 词典 URL 指向 `http://127.0.0.1:9/` + 窗口 `spellcheck:false` 关闭；实测启动 60 秒无任何 Established 连接，词典目录为空。
- **无自动更新/遥测**：没有 `publish`、`electron-updater`、analytics/telemetry 依赖。
- **无 OneDrive/SharePoint**：应用不调用云 API；项目与产物都在本地磁盘。
- **构建期有下载**：`npm install` / `package:win` 会下载 Electron 与 NSIS 二进制（本机使用 npmmirror 镜像）；这是开发机行为，与最终用户运行无关。
- **安装期注册表**：只有 NSIS 安装版写 HKCU 卸载键与快捷方式；portable 运行时不写注册表。

> 运行时只读取本地文件并使用应用内 tokenized 协议；如需复核，可用 `Get-NetTCPConnection` 或 Chromium net-log 观察，正常启动后应无 Established 连接。

---

## 4. 构建产物

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `release/FolderExplorer-1.0.0-portable.exe` | 111,959,932 B | `BB9E910075B7EC5F16036F43693BA2AAA2DAB9AA8098F56B91EDBD80304E1B72` |
| `release/FolderExplorer-1.0.0-setup.exe` | 123,197,080 B | `E9BA6351D84D792D6DAADAD511C1BB3CD2A4418D8CCF00C2AA384FE014C75F9E` |

校验文件：[release/SHA256SUMS.txt](release/SHA256SUMS.txt)

> 未签名。portable 与 NSIS 都是单用户、不需要管理员权限。`release/win-unpacked` 已删除（可重新打包生成）。

---

## 5. 已实测数据

| 指标 | 结果 |
| --- | --- |
| 单元测试 | 4 文件 / 40 测试通过 |
| 真实 Electron E2E | 18/18 通过（真实 sandbox） |
| 10,000 项目录主进程列表 | 242–257 ms |
| 10,000 项首屏可见行 | 330 ms |
| 10,000 项 DOM 行数 | 40（滚动后 57） |
| 10,000 项滚动高度 | 280,028 px（行高 28） |
| 媒体协议 | 200 / 206（前缀、后缀、开区间）/ 416 / 404 / HEAD / OPTIONS 正确 |
| 预览默认尺寸 | 1120×630（16:9） |
| 网格最大化 | 2560×1377 仍为 2×2 |

---

## 6. 仍需人工确认

### P0：普通桌面双击 portable

```text
双击 release\FolderExplorer-1.0.0-portable.exe
```

完整性标签已修复，不需要任何命令行参数；本轮已无参数启动验证，建议在 Explorer 里再确认一次。

### P1：NSIS 安装/卸载

运行 `release\FolderExplorer-1.0.0-setup.exe`，确认无管理员提权、安装到当前用户、卸载干净（本轮只验证构建）。

### P2：可选

- 真实 MP4/H.264 与带密码 PDF。
- macOS/Linux 实机打包与点文件隐藏规则。
- axe/WCAG 对比度扫描。
- 分栏工具条约 72px，视觉规范写「约 44px」；如要压缩需重新截图回归。

---

## 7. 本机运行与验证命令

### 7.1 启动（无需 sandbox 参数）

```powershell
cd "C:\path\to\Folder Explorer"
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
node_modules\electron\dist\electron.exe "C:\path\to\Folder Explorer" `
  --remote-debugging-port=9222 `
  --disable-background-timer-throttling `
  --disable-renderer-backgrounding `
  --disable-backgrounding-occluded-windows
```

- **不要**再加 `--no-sandbox`；工作区已是 Medium 完整性。
- 启动前若 `icacls` 显示 `Low Mandatory Level`，先按 3.1 修复。
- 路径一定带引号；`Start-Process` 不会自动加引号。
- 连 CDP：`http://127.0.0.1:9222/json/list`。

### 7.2 自动化

```powershell
npm run typecheck
npm test
npm run test:e2e
npm run build
```

### 7.3 重新打包

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
$env:CSC_IDENTITY_AUTO_DISCOVERY="false"
npm run package:win
```

打包后同步 `README.md`、`ACCEPTANCE.md` 的大小/SHA-256 与 `release/SHA256SUMS.txt`。

---

## 8. 环境坑

- **`ELECTRON_RUN_AS_NODE=1`**：宿主常带；启动 Electron 前删除，否则 `electron.protocol` 未定义。
- **`Start-Process` 带空格路径**：不会自动加引号，导致 Electron 把目录拆成两个参数并创建 `Crashpad` 目录。
- **不要给 GUI 进程重定向 stdout/stderr 到文件**：本宿主会异常退出；用 `--log-file` 或 CDP。
- **窗口遮挡导致定时器节流**：带 `--disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows`。
- **`extract-zip` 在本 shell 解压 Electron 包不完整**：用 `tar -xf <zip> -C <dir>`。
- **不要用 shell 的 `Get-Content -Raw` / `Set-Content` 改写含中文的 UTF-8 文档**：本宿主按 ANSI 读取会造成不可逆乱码；改文件请用文件编辑工具（本轮 ACCEPTANCE/HANDOFF 就是这样被破坏后重写的）。
- **工作区完整性标签**：见 3.1；`npm run test:e2e` 会自动检查。
- `node_modules`、`.electron-cache` 已存在，不要无故删除。

---

## 9. 绝对不要做

- 不要添加任何写文件功能：新建、删除、重命名、移动、复制到、编辑、保存、改属性。
- 不要调用 `shell.openPath`、系统默认程序、Office、LibreOffice、Windows Search、Everything 或系统索引。
- 不要把 Node/FS 暴露给 renderer，不要关闭 `contextIsolation` 或给 renderer 开 `nodeIntegration`。
- 不要用 Apple Logo、SF Symbols、SF Pro 字体文件或复制 Finder 素材。
- 不要为「跑通 Electron」删掉 `sandbox`、CSP、导航限制；正常启动不需要任何 sandbox 参数。
- 不要在没有重新验证的情况下改已通过的契约（分栏状态、Pin 行为、搜索限制、只读边界）。

---

## 10. 新会话可直接使用的开场提示

```text
请先阅读 C:\path\to\Folder Explorer\HANDOFF.md 和 ACCEPTANCE.md。
应用已在真实 Electron 45.6.1 窗口中验证通过（40 单元测试 + 18 项真实 sandbox E2E + 全量手动检查），
portable/installer 已重新打包并与文档哈希一致；应用与安装包均为 asInvoker，不需要管理员权限。
注意：如果双击 EXE 毫无反应，先检查工作区完整性标签（icacls，Low 要提升为 Medium），不要加 --no-sandbox 或怀疑管理员权限。
剩余只需人工确认：双击 portable 能出现窗口、NSIS 安装/卸载。
不要重写应用、不要扩大功能范围；若改动源码，请重新跑 typecheck、npm test、npm run test:e2e、重新打包并同步哈希与截图。
```
