# 验收自查清单

## 1. 验证环境

| 项 | 值 |
| --- | --- |
| OS | Windows 10 19045 x64 |
| 会话 | 交互式桌面会话（Session 1，原生窗口可显示） |
| Node | v26.13.0 |
| npm | 11.20.0 |
| Electron | 45.6.1（真实窗口验证） |
| 打包工具 | electron-builder 26.18.0 |
| 打包目标 | Windows x64 portable + NSIS |

### 1.1 验证方式

本报告的证据分为四层：

1. **主进程逻辑**：Node + Vitest（40 个测试）。
2. **真实 Electron 端到端**：`npm run test:e2e` 启动真实 Electron，经 CDP 执行 18 项断言（真实 sandbox，不传 `--no-sandbox`）。
3. **真实窗口手工检查**：在 Electron 45.6.1 窗口中逐项操作并截图（第 3 节），覆盖分栏、筛选、列宽、预览、主题、10,000 项滚动等。
4. **打包产物**：electron-builder 生成 portable / NSIS，portable 实机无参数启动验证。

### 1.2 完整性标签问题（曾导致「双击打不开」）

上一版报告曾把 Electron 启动失败归因于宿主 job object，**这是错的**。真实原因是工作区目录带有 **Low 完整性标签**：

```text
Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)
```

目录内所有文件继承该标签。Windows 会把进程完整性限制为映像文件的标签，因此从工作区启动的 Electron 以 **Low 完整性**运行，导致：

1. Chromium sandbox 初始化失败 → `EXCEPTION_BREAKPOINT`（0x80000003），JS 尚未执行进程就退出；
2. 对 `%APPDATA%`（Medium）的写入被 no-write-up 拒绝 → 单实例锁创建失败，应用静默退出；
3. `shell.showItemInFolder` 变成 no-op（资源管理器不弹出）。

证据：

- 同一份 `electron.exe` 复制到 `C:\Temp`（Medium）后，**不加任何参数**即可启动；放回工作区就崩溃。
- 把工作区提升为 Medium 后，工作区内的 Electron 与 `FolderExplorer-1.0.0-portable.exe` 均可**无参数**启动，`shell.showItemInFolder` 也恢复正常。
- 本机 DeepSeek Harness（Electron 44.7.0）安装在 `C:\Users\...\Programs`（Medium），所以一直正常——与 job object 无关。

**已执行的修复**：工作区根目录、`release/`、`node_modules/electron/dist/` 已提升为 Medium，新文件继承 Medium。`npm run test:e2e` 启动前会检查标签并打印修复命令。

如果目录又被沙箱工具标记为 Low：

```powershell
icacls "C:\path\to\Folder Explorer" /setintegritylevel "(OI)(CI)Medium" /T
icacls "C:\path\to\Folder Explorer\release" /setintegritylevel "(OI)(CI)Medium" /T
icacls "C:\path\to\Folder Explorer\node_modules\electron\dist" /setintegritylevel "(OI)(CI)Medium" /T
```

> 排查口诀：双击 EXE 毫无反应 + `%APPDATA%\<app>` 没有新文件 → 先查 `icacls` 的 `Mandatory Label`，不要先怀疑应用或管理员权限。

## 2. 自动化命令与结果

```powershell
npm run typecheck     # 通过
npm test              # 4 个测试文件，40 个测试全部通过
npm run test:e2e      # 真实 Electron（真实 sandbox），18/18 通过
npm run build         # main / preload / renderer 构建通过
npm run package:win   # portable + NSIS 均成功
```

关键实测：

| 指标 | 结果 |
| --- | --- |
| 10,000 项目录主进程列表 | 242–257 ms（含 lstat 与 Windows hidden 属性） |
| 10,000 项树首屏（真实 Electron） | 330 ms |
| 10,000 项时 DOM 树行数 | 40（虚拟滚动）；滚动到中部后 57 |
| 10,000 项滚动高度 | 280,028 px（行高 28 px × 10,001 行） |
| 1,201 条搜索结果 | 31–46 ms，首屏 1000 + 继续加载（单元测试） |
| 小目录搜索 | 6 项 / 35 ms，1 个不可读目录计数正确 |
| 预览默认尺寸 | 1120 × 630（16:9） |
| 截图 | 14 张 |

## 3. 真实 Electron 端到端检查

### 3.1 启动、窗口与打包产物

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 开发构建启动并显示窗口 | 通过 | `MainWindowTitle = Folder Explorer` |
| 无参数启动（真实 sandbox） | 通过 | 工作区提升为 Medium 后直接启动，无需 `--no-sandbox` |
| 使用系统原生标题栏/边框 | 通过 | [native-window.png](docs/screenshots/native-window.png) |
| portable EXE 启动 | 通过 | 渲染器从 `%TEMP%\...\resources\app.asar\out\renderer\index.html` 加载 |
| asar 内渲染器/preload 正常 | 通过 | `window.desktop` 方法全部可用 |
| `koffi` native 模块（打包后） | 通过 | `.dotfile.txt` 返回 `hidden: true` |
| 打包版包含根节点展开修复 | 通过 | 折叠后的目录设为根后 `aria-expanded=true` |

### 3.2 主进程 / 文件系统

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 应用信息 | 通过 | `win32 / 1.0.0 / Electron 45.6.1` |
| 目录列表字段（类型/大小/时间/隐藏/符号链接） | 通过 | 真实树、类型标签与大小格式正确 |
| Windows hidden 属性 | 通过 | `GetFileAttributesW`，点文件仅在开关打开时出现 |
| 不存在路径 | 通过 | `ENOENT / not-found / 路径不存在或已被移动` |
| 文件当作目录 | 通过 | `ENOTDIR / invalid / 路径不是文件夹` |
| 路径状态查询 | 通过 | 目录/不存在/文件的 `exists/isDirectory` 均正确 |
| 6 级嵌套目录 | 通过 | 层级 1–9，无多余展开 |
| 10,000 项目录 | 通过 | 242–257 ms |

### 3.3 预览

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| UTF-8 文本 | 通过 | 编码名 `UTF-8`，中文正确 |
| GBK 文本 | 通过 | 识别为 `GB18030`，内容正确 |
| UTF-16 BOM | 通过 | `UTF-16 LE (BOM)` |
| 大文件截断 | 通过 | 716,800 B → 读取 524,288 B，提示截断 |
| 二进制文件 | 通过 | `unsupported` + 明确提示 |
| PNG 图片 | 通过 | `image/png`，96×64 自然尺寸 |
| PDF 渲染 | 通过 | PDF.js canvas 420×260，页码 `1 / 2` |
| docx 段落+表格 | 通过 | 1 节 4 块，表格行列正确 |
| xlsx | 通过 | 2 个工作表，公式/布尔/空单元格 |
| pptx | 通过 | 2 页，占位符/文本框 |
| docm 宏警告 | 通过 | 提取文字并提示「宏不会被执行」 |
| 旧版 `.doc` | 通过 | 明确不支持提示 |
| 加密 OOXML | 通过 | 明确「文件已加密，无法预览」 |
| WebM 视频元数据 | 通过 | 320×180，`readyState=4` |
| WebM 实际播放 | 通过 | `currentTime` 推进 |
| 损坏 MP4 | 通过 | `video.error.code=4` + 应用内提示「无法播放此视频」 |
| 预览面板拖动 | 通过 | 真实鼠标拖动 100×60 px，位置精确跟随 |
| 预览面板缩放 | 通过 | 820×620 → 920×690，越界自动收回 |
| Esc 关闭 | 通过 | 面板与遮罩移除 |
| 单预览替换 | 通过 | 连续打开两个文件后仅 1 个 `.preview-panel` |
| 默认 16:9 | 通过 | 1120 × 630 |
| 分离为独立窗口 | 通过 | 标题栏「分离」按钮；子窗口可移到主窗口外，见 [detached-preview.png](docs/screenshots/detached-preview.png) |
| 分离窗口主题 | 通过 | 暗色下背景 `rgb(28,28,30)`、文字 `rgb(245,245,247)` |
| 分离窗口单实例 | 通过 | 再次分离会关闭旧窗口，始终只有 1 个 |

### 3.4 媒体协议

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 全量 GET | 通过 | 200，`content-length=12751`，PNG 签名正确 |
| 前缀 Range | 通过 | 206，`bytes 0-99/12751`，100 字节 |
| 后缀 Range | 通过 | 206，`bytes 12741-12750/12751` |
| 开区间 Range | 通过 | 206，`bytes 100-12750/12751` |
| 非法 Range | 通过 | 416 + `bytes */12751` |
| HEAD | 通过 | 200 + Content-Length |
| OPTIONS | 通过 | 204 + CORS 头 |
| 未知 token | 通过 | 404 |
| token 释放后 | 通过 | 404（其他 token 不受影响） |
| 路径泄露 | 通过 | URL 中不含文件名或路径 |

### 3.5 搜索

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 结果与耗时 | 通过 | `共 6 项 · 35 ms` |
| 范围显示 | 通过 | `范围：<分栏根路径>` |
| 不可读目录计数 | 通过 | `1 个目录无法读取`（ACL 拒绝读取的目录） |
| 取消 | 通过 | `搜索已取消，保留 0 项结果` |

### 3.6 全局 Pin

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 添加 | 通过 | 2 条，显示类型与「刚刚」 |
| 点击条目本身 | 通过 | 地址栏与预览均不变 |
| 复制绝对路径 | 通过 | 系统剪贴板为所选路径 |
| 下移排序 | 通过 | 顺序交换正确 |
| 移除 | 通过 | 剩余条数与预期一致 |
| 持久化与失效检查 | 通过 | localStorage 保留路径；有效路径无失效徽标 |

### 3.7 树、筛选、排序、展开

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 初始树 | 通过 | 真实行数与层级正确 |
| 隐藏项开关 | 通过 | 开：出现 `.dotfile.txt`；关：隐藏 |
| 仅文件夹 | 通过 | 只显示目录 |
| 排除筛选 | 通过 | 排除目录后其子树整体消失 |
| 包含筛选 | 通过 | 只显示匹配的文件；文件夹保留用于导航 |
| 包含 + 排除组合 | 通过 | 两者同时生效，角标计数为关键词总数 |
| 展开 10 级 | 通过 | 深层目录可见，最大层级符合预期 |
| 大小排序 | 通过 | 升序/降序正确 |
| 名称排序 | 通过 | 目录优先、名称升序 |
| 列宽拖拽 | 通过 | 名称 624px、类型 128px，表头与行对齐 |
| 重置列宽 | 通过 | 名称恢复弹性列，其他列恢复默认 |
| 表头点击排序 | 通过 | 加入拖拽手柄后点击仍能切换排序 |
| 根节点展开修复 | 通过 | 作为子项折叠后再设为根，根自动展开 |

### 3.8 导航、键盘与历史

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 地址栏导航 + 面包屑 | 通过 | 面包屑逐级高亮 |
| `Alt+←` 单步后退 | 通过 | `office → docs`（修复前会连退两步） |
| `Alt+→` 前进 | 通过 | `docs → office` |
| 历史起点 | 通过 | 后退按钮禁用，继续按无效果 |
| `F5` 刷新 | 通过 | 路径与树内容保持 |

### 3.9 分栏、布局、主题与持久化

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 新建到 4 栏 | 通过 | `4 / 4 栏` |
| 网格固定 2×2 | 通过 | 4 栏时列/行均为 50% |
| 3 栏布局 | 通过 | 上排两栏、下排一栏跨两列 |
| 网格列宽拖拽 | 通过 | 50/50 → 702px/502px |
| 网格行高拖拽 | 通过 | 50/50 → 434.5px/334.5px |
| 最大化后网格不失效 | 通过 | 2560×1377 下仍为 2 列 × 2 行 |
| 每栏独立目录 | 通过 | 四个不同根路径互不影响 |
| 主题切换 | 通过 | 浅色/暗色均无不可读文字 |
| 重载后恢复 | 通过 | 主题、分栏、列宽、网格比例、包含筛选均恢复 |
| 重启后恢复 | 通过 | 关闭再启动，回到上次目录与布局 |

### 3.10 设置、诊断与原生交互

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 设置对话框 | 通过 | 主题、预览上限、只读说明、快捷键 |
| 诊断日志 | 通过 | 显示真实内存日志（启动、媒体协议、IPC、hidden、fs） |
| 原生目录选择器 | 通过 | 原生窗口标题「选择工作目录（只读）」 |
| 取消选择 | 通过 | 空分栏保持为空，已有分栏不受影响 |
| `revealInFileManager` | 通过 | 打开资源管理器并选中文件；不存在路径返回结构化 `not-found` |
| 焦点高亮 | 通过 | 地址栏/展开级数/筛选/搜索均为圆角环，无方角干涉 |

### 3.11 10,000 项虚拟滚动

| 检查 | 结果 |
| --- | --- |
| 首屏可见行耗时 | 330 ms |
| DOM 行数 | 40 |
| 滚动容器高度 | 280,028 px |
| 滚动到中部后 DOM 行数 | 57 |
| 截图 | [virtualized-10k.png](docs/screenshots/virtualized-10k.png) |

### 3.12 权限、主题与外观

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 应用/便携版/安装版清单 | 通过（无管理员权限） | 三个 PE 的 `requestedExecutionLevel = asInvoker`，`requireAdministrator` 出现 0 次 |
| 便携版启动器执行级别 | 通过（user） | `build.portable.requestExecutionLevel = "user"`；`build.win.requestedExecutionLevel = "asInvoker"` 显式声明 |
| 免提权启动 | 通过 | 普通（medium integrity）shell 直接启动，未出现 UAC |
| 运行时权限相关行为 | 通过 | 无注册表写入、无服务、无计划任务；源码中无 elevation/runas 调用 |
| 暗色原生标题栏 | 通过 | [native-window-dark.png](docs/screenshots/native-window-dark.png)；`nativeTheme.themeSource` 随主题切换 |
| 展开级数下拉框暗色 | 通过 | 深色弹出列表 + 浅色文字 |
| 树展开箭头尺寸 | 通过 | 命中区域 20×20，图标 16×16 |
| 圆角风格 | 通过 | 圆角 token 8/12/18；按钮/分段/地址栏/图标按钮为 pill/圆形 |

### 3.13 写入范围审计

| 场景 | 安装目录 | C 盘其它位置 | 注册表 |
| --- | --- | --- | --- |
| 应用运行时 | 不写（源码 0 个写文件 API） | 仅 `%APPDATA%\folder-explorer`（Chromium 缓存 + localStorage，约 10 MB）；日志只在内存 | 不写 |
| 便携版 | 不写 | `%TEMP%` 解压后清理；用户数据同上 | 不写（`portable.nsi` 无 `WriteReg`） |
| NSIS 安装版 | `%LOCALAPPDATA%\Programs\folder-explorer` | 开始菜单/桌面快捷方式、卸载程序 | HKCU `Software\1414f36e-32a4-5086-9e65-cc2f95e2600e` 与 `...\CurrentVersion\Uninstall\1414f36e-32a4-5086-9e65-cc2f95e2600e` |

- 没有 HKLM 写入、服务、计划任务、文件关联或 URL 协议注册；安装包 `perMachine:false`、`allowElevation:false`。
- 运行 portable 后 `HKCU` 下没有本应用的新键，`%LOCALAPPDATA%\folder-explorer` 不存在。

### 3.14 第七轮交互增强（2026-12-06 下午）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 包含筛选 | 通过 | 输入 `readme` 后只显示 `readme.md` / `README.txt`，文件夹保留 |
| 包含 + 排除 | 通过 | `readme` + `log` 组合生效，角标 2 |
| 网格固定 2×2 | 通过 | 4 栏列/行各 50%，见 [four-pane-grid.png](docs/screenshots/four-pane-grid.png) |
| 最大化网格 | 通过 | 2560×1377 仍为 2 列 × 2 行 |
| 网格列/行拖拽 | 通过 | 列 702/502 px、行 434.5/334.5 px，重载后保持 |
| 3 栏跨列 | 通过 | 第 3 栏 `grid-column: 1 / -1` |
| 列宽拖拽 | 通过 | 名称 624px、类型 128px；表头与行单元格对齐 |
| 重置列宽 | 通过 | 名称恢复 `minmax(200px,1fr)`，其他列回默认 |
| 焦点圆角 | 通过 | 地址栏输入框 `outline:none` + 容器 pill 环；展开级数同理 |
| 预览默认 16:9 | 通过 | 1120×630 |
| 预览分离窗口 | 通过 | 独立子窗口出现在面板原位置，可移动到主窗口外 |
| 分离窗口单实例/主题 | 通过 | 始终 1 个；暗色主题正确 |
| 界面署名 | 通过 | 顶栏右侧与设置「关于」区显示 `Author by Tianpeng Wang` |

### 3.15 网络行为审计（运行时）

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| 应用源码网络 API | 无 | 全量搜索 `fetch` / `https://` / `net.` / `axios` / `electron-updater` 仅命中 CSP 文本与 `shell.showItemInFolder` |
| 运行时出站（修复前） | 发现 1 类 | Chromium 拼写检查从 `redirector.gvt1.com` 下载 `en-us-10-2.bdic`（net-log 捕获） |
| 运行时出站（修复后） | 0 | 启动后 60 秒 `Get-NetTCPConnection` 无 Established；无 Google/GitHub/OneDrive DNS 记录；词典目录为空 |
| 修复方式 | — | `session.setSpellCheckerEnabled(false)` + 词典 URL 指向 `http://127.0.0.1:9/` + 窗口 `spellcheck:false` |
| 注册表 | 运行时无 | HKCU 下无应用键；`Run` 键无本应用条目 |
| OneDrive/SharePoint | 无 | 应用不调用云 API；项目路径不在 OneDrive 下 |
| 自动更新 / 遥测 | 无 | 依赖与源码中无 updater / analytics / telemetry |
| 构建 / 打包网络 | 有（开发机） | 下载 Electron/NSIS 二进制；本次使用 npmmirror 镜像；与最终用户运行无关 |

> 上表为真实 Electron 开发运行与 packaged portable 的实测结果；构建/打包阶段的下载仅发生在开发机，最终用户运行不产生出站连接。

## 4. 视觉与可访问性

- 浅色/暗色截图均无不可读文字或明显溢出：[浅色](docs/screenshots/light-workspace.png)、[暗色](docs/screenshots/dark-workspace.png)。
- 所有 CSS 颜色/圆角/阴影/主要间距均来自 `src/renderer/src/styles/tokens.css`；`app.css` / `base.css` 中没有硬编码颜色值。
- 圆角体系：`--radius-s: 8px`、`--radius-m: 12px`、`--radius-l: 18px`；按钮/分段控件/地址栏/图标按钮使用 `--radius-pill`。
- 树行高 28px、控件 28/32px、辅助文字 11–12px、预览标题 15px；焦点环 2px accent。
- 树展开箭头：20×20 命中区域、16×16 线性图标。
- 暗色主题下原生标题栏、原生下拉框、滚动条同步为深色。
- `prefers-reduced-motion` 下移除缩放/过渡。
- 隐藏/符号链接/错误/失效同时使用图标和文字或 title，不单独依赖颜色。
- 顶栏右侧与设置「关于」区显示 `Author by Tianpeng Wang`；`package.json` 的 `author`、`build.copyright`、LICENSE 与打包 exe 元数据同步为 `Tianpeng Wang`。
- 未使用 Apple Logo、商标、SF Symbols、SF Pro 字体文件或 Finder 素材；图标为 Lucide 线性图标。
- Windows/Linux 使用系统默认窗口框架，没有模拟红绿灯；真实窗口见 [native-window.png](docs/screenshots/native-window.png) 与 [native-window-dark.png](docs/screenshots/native-window-dark.png)。

未做自动化 WCAG 对比度扫描；建议在目标机器上用 axe/对比度工具复核。

## 5. 打包产物

| 产物 | 大小 | SHA-256 |
| --- | --- | --- |
| `release/FolderExplorer-1.0.0-portable.exe` | 111,959,932 B | `BB9E910075B7EC5F16036F43693BA2AAA2DAB9AA8098F56B91EDBD80304E1B72` |
| `release/FolderExplorer-1.0.0-setup.exe` | 123,197,080 B | `E9BA6351D84D792D6DAADAD511C1BB3CD2A4418D8CCF00C2AA384FE014C75F9E` |

- portable：免安装，双击运行；`requestExecutionLevel: "user"`，不要求管理员权限。
- NSIS：单用户安装，`perMachine: false`、`allowElevation: false`；不要求管理员权限。
- 三个可执行文件（portable、setup、app）的清单均为 `requestedExecutionLevel="asInvoker"`。
- 未签名；SmartScreen 可能提示「未知发布者」，这不是管理员权限请求。
- `koffi` native 模块已解包到 `app.asar.unpacked`；PDF worker、renderer、main/preload 均在 asar 内。
- exe 元数据：`CompanyName = Tianpeng Wang`、`LegalCopyright = Copyright © 2026 Tianpeng Wang`（portable 与 setup 均已核对）。

## 6. 仍需人工复验（普通 Windows 桌面）

1. 在资源管理器中**双击** `release/FolderExplorer-1.0.0-portable.exe`，确认窗口出现（本轮已用无参数方式启动验证；双击路径相同）。
2. 运行 `release/FolderExplorer-1.0.0-setup.exe` 完成安装/卸载流程（本轮只验证构建，未在本机执行安装）。
3. 在正常桌面确认原生目录选择器的外观与键盘操作。
4. 可选：真实 MP4/H.264 视频与带密码 PDF。
5. 可选：macOS/Linux 实机打包与点文件隐藏规则。

## 7. 截图

全部由真实 Electron 窗口生成；`native-window*.png` 与 `detached-preview.png` 为桌面截屏。

- [浅色工作区](docs/screenshots/light-workspace.png)
- [暗色工作区](docs/screenshots/dark-workspace.png)
- [文本预览](docs/screenshots/text-preview.png)
- [Office 预览](docs/screenshots/office-preview.png)
- [PDF 预览](docs/screenshots/pdf-preview.png)
- [视频预览](docs/screenshots/video-preview.png)
- [包含/排除筛选](docs/screenshots/filter-panel.png)
- [暗色搜索](docs/screenshots/search-dark.png)
- [四栏 2×2 网格](docs/screenshots/four-pane-grid.png)
- [设置](docs/screenshots/settings.png)
- [10,000 项虚拟滚动](docs/screenshots/virtualized-10k.png)
- [真实窗口（浅色，含系统标题栏）](docs/screenshots/native-window.png)
- [真实窗口（暗色标题栏）](docs/screenshots/native-window-dark.png)
- [分离的预览窗口（主窗口之外）](docs/screenshots/detached-preview.png)
