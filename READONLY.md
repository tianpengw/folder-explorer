# 只读实现说明

本文档对应 `src/` 中的应用运行时。测试目录中的临时夹具生成不参与应用运行，单独说明见文末。

## 1. 只读不变量

应用层遵守以下不变量：

1. 不调用任何写文件 API：不创建、不删除、不重命名、不移动、不复制到、不编辑、不保存、不修改属性、不修改权限。
2. 打开文件时显式使用只读模式：`fsp.open(path, 'r')`；文件流使用默认只读或显式 `flags: 'r'`。
3. 不调用系统默认程序打开文件。唯一的外部定位调用是 `shell.showItemInFolder(path)`，只用于在系统文件管理器中定位并选中目标。
4. 不调用 Office、LibreOffice、宏运行时或系统索引服务。
5. 渲染进程不直接获得 Node/Electron 文件系统能力。
6. 预览内容不写回原文件；Office 解析只在内存中进行。
7. 搜索不读取文件内容，只对 `readdir` 返回的名称做大小写不敏感匹配。

## 2. 进程边界

```text
Renderer (sandboxed)
  React UI only
      │  window.desktop.*
      ▼
Preload (contextIsolation)
  contextBridge.exposeInMainWorld('desktop', <whitelisted API>)
      │  ipcRenderer.invoke / on (fixed channels)
      ▼
Main process
  fs.promises read-only calls
  Office parsers (memory)
  tokenized read-only media protocol
  shell.showItemInFolder (locate only)
  dialog.showOpenDialog({ properties: ['openDirectory'] })
```

- `BrowserWindow.webPreferences`: `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`webSecurity: true`、`allowRunningInsecureContent: false`。
- Preload 只暴露 `DesktopApi` 中固定的方法，不暴露 `ipcRenderer`、`fs`、`path` 或 `process`。
- IPC 通道集中在 [src/shared/ipc.ts](src/shared/ipc.ts)，主进程逐个校验参数。
- `will-navigate` 只允许应用自身 URL；`setWindowOpenHandler` 一律拒绝；禁止 `webview`；权限请求默认拒绝。
- 渲染进程 CSP 禁止 `object-src`、`frame-src`，限制脚本、图片、媒体和 `connect-src`。

## 3. 全部文件系统调用

下表列出 `src/main` 中所有文件系统 API 调用及用途。没有其他 `fs` 调用。

| 文件:行 | 调用 | 模式/用途 | 是否写 |
| --- | --- | --- | --- |
| [fs-service.ts:63](src/main/fs-service.ts#L63) | `fsp.lstat(fullPath)` | 读取条目元数据；不跟随符号链接 | 否 |
| [fs-service.ts:110](src/main/fs-service.ts#L110) | `fsp.readdir(path, { withFileTypes: true })` | 列目录 | 否 |
| [fs-service.ts:135](src/main/fs-service.ts#L135) | `fsp.lstat(absolutePath)` | Pin/路径有效性检查 | 否 |
| [search-service.ts:171](src/main/search-service.ts#L171) | `fsp.readdir(dirPath, { withFileTypes: true })` | 递归搜索目录遍历 | 否 |
| [search-service.ts:270](src/main/search-service.ts#L270) | `fsp.stat(rootPath)` | 验证搜索根目录 | 否 |
| [preview-service.ts:240](src/main/preview-service.ts#L240) | `fsp.open(filePath, 'r')` | 文本预览以只读方式打开 | 否 |
| [preview-service.ts:242](src/main/preview-service.ts#L242) | `handle.stat()` | 读取文件大小 | 否 |
| [preview-service.ts:247](src/main/preview-service.ts#L247) | `handle.read(...)` | 读取文本预览字节 | 否 |
| [preview-service.ts:302](src/main/preview-service.ts#L302) | `fsp.lstat(filePath)` | 预览前类型检查；符号链接拒绝预览 | 否 |
| [media-protocol.ts:88](src/main/media-protocol.ts#L88) | `fsp.lstat(absolutePath)` | 注册媒体文件前验证普通文件 | 否 |
| [media-protocol.ts:137](src/main/media-protocol.ts#L137) | `fsp.stat(record.path)` | 流式响应时读取大小/类型 | 否 |
| [media-protocol.ts:163](src/main/media-protocol.ts#L163) | `createReadStream(path, { start, end, flags: 'r' })` | 图片/PDF/视频的 Range 流 | 否 |
| [media-protocol.ts:179](src/main/media-protocol.ts#L179) | `createReadStream(path, { flags: 'r' })` | 图片/PDF/视频的完整流 | 否 |
| [office/index.ts:61](src/main/office/index.ts#L61) | `fsp.open(filePath, 'r')` | Office 文件以只读方式打开 | 否 |
| [office/index.ts:63](src/main/office/index.ts#L63) | `handle.readFile()` | 将只读 handle 内容读入内存 | 否 |
| [office/index.ts:95](src/main/office/index.ts#L95) | `fsp.lstat(filePath)` | Office 文件类型/大小检查 | 否 |
| [ipc.ts:131](src/main/ipc.ts#L131) | `fsp.lstat(target)` | 执行“在系统文件管理器中显示”前检查路径存在 | 否 |

补充：

- `koffi` 只调用 `kernel32.dll!GetFileAttributesW` 读取 Windows hidden 属性，不调用 `SetFileAttributes`。
- `JSZip` 只对内存中的 `Buffer` 调用 `loadAsync` / `async('string')`，不写 ZIP。
- PDF.js 通过 `peek-media:` 协议读取，主进程用只读流响应。
- `fs.createReadStream` 默认 `flags: 'r'`，并在媒体协议中显式写为 `flags: 'r'`。
- 没有 `writeFile`、`appendFile`、`createWriteStream`、`mkdir`、`rename`、`copyFile`、`rm`、`unlink`、`chmod`、`chown`、`utimes`、`truncate` 等调用。

### 不在上表但属于系统交互的调用

| 文件:行 | 调用 | 用途 | 说明 |
| --- | --- | --- | --- |
| [ipc.ts:74](src/main/ipc.ts#L74) | `dialog.showOpenDialog({ properties: ['openDirectory'] })` | 选择工作目录 | 只读选择；不传 `createDirectory` |
| [ipc.ts:137](src/main/ipc.ts#L137) | `shell.showItemInFolder(target)` | 在系统文件管理器中定位并选中 | 不打开文件；唯一的系统文件管理器调用 |
| [ipc.ts:149](src/main/ipc.ts#L149) | `clipboard.writeText(text)` | 复制路径/日志到剪贴板 | 系统剪贴板，不写文件 |

## 4. 预览安全

- 文本、Office 内容以文本节点渲染，不拼 HTML。
- 图片通过 token 化的 `peek-media:` 协议；URL 中不含原始路径。媒体句柄有 30 分钟 TTL。
- 符号链接文件默认不预览，避免跟随链接读取。
- PDF 使用 PDF.js，禁用自动执行 PDF 内嵌脚本；通过固定 token 只读流获取数据。
- Office 不执行宏，不解析外部关系去发起网络请求。
- `fast-xml-parser` 设置实体展开上限，避免 XML 实体膨胀。
- JSZip 检查单条目解压大小上限，Office 文件总大小上限 120 MB。

## 5. 应用自身状态写入

只读边界针对**用户文件**。应用保存自身 UI 状态时使用：

- 渲染进程 `localStorage`：
  - `fe.workspace.v1`：主题、预览阈值、布局、分栏 ID/宽度、Pin。
  - `fe.pane.v1.<id>`：工作目录、历史、展开/折叠路径、显示选项、筛选、排序、列、滚动位置。
- 主进程内存日志（最多 600 条），不写磁盘。
- Electron/Chromium 自己维护用户配置目录和缓存（`%APPDATA%\folder-explorer`，可用 `--user-data-dir` 重定向）。应用代码不直接写这个目录，也不写工作目录中的用户文件。

如果要求连 Chromium 自身的 profile 缓存都完全不落盘，则布局/Pin 持久化将无法实现；当前实现选择“应用不调用写文件 API，UI 状态存于 localStorage”的边界，并已在需求确认阶段记录。

## 6. 只读代码审查

在仓库根目录执行：

```powershell
# 应用源码中的写 API 搜索（应为空或仅测试/文档）
Get-ChildItem src -Recurse -Include *.ts,*.tsx |
  Select-String -Pattern 'writeFile\s*\(|appendFile\s*\(|createWriteStream\s*\(|mkdir\s*\(|renameSync\s*\(|rename\s*\(|copyFile\s*\(|unlink\s*\(|rmSync\s*\(|rmdir\s*\(|chmod\s*\(|chown\s*\(|utimes\s*\(|truncate\s*\('
```

注意：`truncated`、`truncateMiddle` 等只是变量/函数名，不是写文件 API。

所有文件打开均为只读：

```powershell
Get-ChildItem src\main -Recurse -Include *.ts |
  Select-String -Pattern "fsp\\.open|createReadStream|flags: 'r'"
```

## 7. 测试代码说明

`test/` 下的部分测试为了自包含，会在系统临时目录创建测试文件并清理；这是开发/测试夹具，不会编译进应用，也不会在应用运行时执行。测试代码明确标注了 `Dev/test fixture generation only`。应用运行时代码只在 `src/`。
