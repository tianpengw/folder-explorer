# Office 文字预览技术方案与限制

## 1. 目标与非目标

目标：在应用内以严格只读方式提取 Word / Excel / PowerPoint Open XML 的文字，用于快速查看内容。

非目标：

- 不保证版式、字体、分页、颜色、图片、图表、形状位置或页面外观。
- 不执行宏，不执行嵌入对象，不调用 Office、LibreOffice、COM 或系统转换器。
- 不解析文档密码，不尝试解密。
- 不读取备注、批注、图表数据、嵌入对象、动画和媒体。

## 2. 技术架构

实现位于 [src/main/office](src/main/office)：

```text
preview-service.ts
  ├─ 检查普通文件 / 大小上限
  ├─ 通过 fsp.open(path, 'r') 只读读入 Buffer
  ├─ 检查 OLE / ZIP 魔数
  ├─ JSZip.loadAsync(buffer)  （只在内存）
  ├─ fast-xml-parser 解析 OOXML XML（preserveOrder）
  └─ 返回 OfficeSection[] / OfficeBlock[] 给渲染进程
```

- `JSZip`：读取 OOXML ZIP 容器，不写盘。
- `fast-xml-parser`：使用 `preserveOrder: true` 保留段落、表格、幻灯片顺序；设置实体展开上限。
- 渲染进程只接收**结构化文字**（段落/表格/幻灯片），不接收原始 XML 或文件 Buffer。
- 渲染使用 `<p>`、`<table>` 和文本节点，不注入 HTML。

## 3. 格式处理

### DOCX / DOCM

读取 `word/document.xml`，遍历正文顺序：

- 段落（`w:p`）：提取 `w:t` 文本，处理 `w:tab`、`w:br`、`w:cr`、不换行连字符、软连字符。
- 表格（`w:tbl`）：按行（`w:tr`）和单元格（`w:tc`）输出二维字符串；单元格内多段落用换行连接，嵌套表格扁平为文字行。
- 段落和表格按文档中出现顺序输出。
- 跳过删除文本（`w:delText`）、域代码（`w:instrText`）。
- `.docm` 与 `.docx` 使用同一提取路径，额外显示“宏不会被执行”的警告。

### XLSX / XLSM

读取 `xl/workbook.xml`、关系文件、`xl/sharedStrings.xml` 和各 `xl/worksheets/sheetN.xml`：

- 按工作簿中的工作表顺序输出，名称为工作表名。
- 支持共享字符串、内联字符串、布尔、错误值、数字、公式缓存值和公式文本回退。
- 公式无缓存值且存在 `<f>` 时显示 `=公式`；有缓存值时优先显示缓存值。
- 单元格按 A、B、C 列顺序对齐，空单元格保留占位。
- 不解析样式，日期可能显示为 Excel 序列值。
- 不解析合并单元格、图表、图片、条件格式、数据透视表和宏。

### PPTX / PPTM

读取 `ppt/presentation.xml` 与关系文件以确定幻灯片顺序，再逐个读取 `ppt/slides/slideN.xml`：

- 遍历 `a:p` 段落，提取 `a:t` 文本和 `a:br` 换行。
- 覆盖标题、占位符、文本框、表格文字。
- 不读取 `ppt/notesSlides`（备注）、图表 XML、动画、媒体和嵌入对象。
- `.pptm` 额外显示宏不会执行的警告。

## 4. 加密、宏与旧格式

| 输入 | 行为 |
| --- | --- |
| `.docx/.xlsx/.pptx` 且 ZIP 容器 | 正常提取 |
| `.docm/.xlsm/.pptm` 且 ZIP 容器 | 正常提取文字；显示宏警告；不读取/执行宏 |
| OOXML 扩展名但文件是 OLE Compound File | 视为加密/受密码保护 OOXML，提示“文件已加密，无法预览” |
| `.doc/.xls/.ppt` | 提示“暂不支持文字预览”；不调用外部转换器 |
| ZIP 加密或读取被拒 | 提示加密/无法预览 |
| 损坏或缺少必要 XML | 显示 Office 文字提取失败，不阻塞主界面 |

## 5. 安全上限

防止异常/恶意文件导致主进程内存或 UI 卡死：

| 限制 | 默认值 |
| --- | --- |
| Office 文件总大小 | 120 MB |
| 单个 XML 条目解压后大小 | 80 MB |
| DOCX 输出块数 | 30,000 |
| DOCX 总字符数 | 5,000,000 |
| DOCX 表格行数 | 20,000 |
| DOCX 表格单元格数 | 100,000 |
| XLSX 每工作表行数 | 10,000 |
| XLSX 每工作表单元格数 | 50,000 |
| XLSX 工作表数 | 100 |
| XLSX 共享字符串数 | 200,000 |
| PPTX 幻灯片数 | 500 |
| PPTX 每页段落数 | 2,000 |
| PPTX 总字符数 | 5,000,000 |
| XML 实体展开总量 | 200,000 次 / 20,000,000 字符 |

超过上限时返回可读警告并截断，不修改原文件。

## 6. 错误提示

- 加密：`文件已加密，无法预览`
- 旧格式：`暂不支持 .doc 文字预览`
- 文件过大：`Office 文件超过 120 MB，无法在应用内预览。`
- 结构损坏：`Office 文字提取失败` / `文件不是有效的 Office Open XML 文件`
- 权限/占用：由统一 `FileErrorInfo` 映射为中文错误信息。

## 7. 测试验证

测试夹具位于 `test/fixtures/`，由真实 Python `python-docx`、`openpyxl`、`python-pptx` 生成：

- DOCX：标题、正文、2×2 表格、多行单元格，验证段落和表格顺序。
- XLSX：两个工作表、共享/内联字符串、数字、布尔、空单元格、无缓存公式。
- PPTX：两页、标题、占位符、文本框、表格文字。
- `.docm/.xlsm/.pptm`：OOXML 内容 + 宏警告。
- 旧 OLE 文件、伪造加密 OLE、损坏 ZIP：错误路径。

单元测试：`test/office.test.ts`、`test/preview.test.ts`。

## 8. 已知限制

- 不保证段落样式、表格边框、列宽、合并、字体、图片、图表、形状位置。
- 不读取批注、修订、页眉页脚、脚注、目录缓存、备注、图表数据。
- 公式只在有缓存值时显示结果；否则显示公式文本。
- 日期/货币/百分比不做样式格式化。
- 非标准 OOXML 生成器可能使用不常见结构，可能导致部分内容缺失。
- Office 文件必须可被 JSZip 作为未加密 ZIP 读取；受密码保护文件不支持。
