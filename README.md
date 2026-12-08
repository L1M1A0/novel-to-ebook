# 小说转电子书

> TXT → 带可跳转目录的 DOCX → EPUB3，全程离线、文字不删减。

一个把网络小说 TXT 整理成正式电子书的跨平台桌面应用。选好文件、点一下开始，就能得到带 Word 原生可点击目录的 DOCX，或符合 EPUB3 标准的 `.epub` 电子书。整个转换在本机完成，不上传任何内容。

## 功能亮点

### 目录是真能点的
生成的 DOCX 使用 Word 原生 `TOC` 域 + `HYPERLINK \l` + `PAGEREF` + 书签，不是静态文本。在 Word / WPS 里打开即可点击目录跳转到对应章节，按 F9 还能刷新页码。章节标题套用 `Heading 1 / Heading 2` 样式，自动生成大纲级别。

### 一个字都不删
转换前后做**去空白逐字比对**：源 TXT 作为连续完整子串出现在 DOCX 正文中，EPUB 又与 DOCX 逐字一致。重复章号、缺号、笔误、乱码片段、番外重复标题都按原样保留，只在运行日志里提示，不擅自“修正”。

### 章节识别懂中文网文
支持 `第N章 标题`、`第N卷 书名 第N章 标题`、`番外篇`、`###感言###` 等常见写法；中文数字与阿拉伯数字都能解析。一行里出现多个章号会判为正文，避免误入目录；相邻重复空标题会降级为正文，不产生空目录项。

### 排版一次到位
正文统一首行缩进两个汉字字符（`firstLineChars=200`）、两端对齐；超长段落按句读自动重排，不丢字也不产生超长段。卷标题、章节标题、正文分别有独立样式。

### 标准 EPUB3
按 EPUB3 规范生成 `mimetype`（首个条目且不压缩）、`container.xml`、`content.opf`、双目录（`nav.xhtml` + `toc.ncx`）、`style.css`，每章一个独立 XHTML，正文 `text-indent: 2em`。目录链接经过悬空检查，主流阅读器可直接打开。

### 批量与进度
支持一次拖入多个文件批量处理，逐个显示阶段进度（读取 / 识别章节 / 生成 DOCX / 生成 EPUB / 校验 / 完成 / 失败 / 已取消），可随时取消；失败的文件不影响队列里其余文件。

### 输出目录自动跟随
不手填路径时，输出目录自动设为导入文件所在目录（多文件取公共父目录），产物和源文件放在一起。也可以浏览指定，或点“跟随文件目录”恢复默认。

### 全程离线
编码检测、章节识别、DOCX/EPUB 生成与校验全部在本机完成，不依赖任何在线服务、不需要 Python 环境，书稿不会离开电脑。

## 技术要点

- **技术栈**：Electron 33 + React 18 + TypeScript + electron-vite + electron-builder，Windows / macOS / Linux 均可打包。
- **进程隔离**：主进程负责文件读写、转换与校验，渲染进程只做界面；两者通过 IPC 通信（文件选择、目录选择、进度推送、取消、打开目录），preload 用 `contextBridge` 暴露最小 API。
- **零运行时依赖**：DOCX 与 EPUB 由 TypeScript 直接生成 OOXML / XHTML 并写入 ZIP，仅依赖 `jszip` 打包、`fast-xml-parser` 做 XML 合法性校验。
- **中文数字解析**：自实现 `cn2num`，支持零/一/十/百/千/万与阿拉伯数字混排，用于章节编号统计、重复与缺号检测。
- **编码自适应**：按 `utf-8-sig → utf-8 → gb18030 → gbk` 顺序尝试解码，兼容常见中文 TXT 编码。
- **完整性校验**：XML 良构检查、TOC/PAGEREF/内部链接数量与一致性检查、首行缩进与标题样式检查、原文连续子串校验、EPUB 与 DOCX 逐字一致校验。
- **超长文档**：采用逐块构建与流式写盘，已实测 250 万字以上的单卷文件可正常转换。

## 界面一览

![小说转电子书应用界面](docs/screenshot.png)

主界面分为处理模式、输出格式、文件拖拽区、输出目录和运行日志几个区域，选择文件后即可开始批量转换。

| 区域 | 功能 |
| --- | --- |
| 处理模式 | `TXT → DOCX / EPUB` 或 `DOCX → EPUB`（把已有 DOCX 补成 EPUB） |
| 输出格式 | `仅 DOCX` / `仅 EPUB` / `DOCX + EPUB` |
| 拖拽区 | 点击选择或拖拽文件，支持 TXT / MD / DOCX，可多选 |
| 输出目录 | 默认跟随导入文件目录，可浏览指定 |
| 运行日志 | 阶段进度、章节统计、原文异常与校验明细 |

## 本地开发

```bash
npm install
npm run dev        # 开发模式
npm run typecheck  # 类型检查
npm run build      # 构建
npm run dist:win   # 打包 Windows 安装包
npm run dist:mac   # 打包 macOS
npm run dist:linux # 打包 Linux
```

打包产物输出到 `dist/`。

## 目录结构

```
src/
  core/      编码检测、章节识别、DOCX/EPUB 生成、校验、转换流水线
  main/      Electron 主进程与 IPC
  preload/   安全 API 桥接
  renderer/  React 界面
```

## 适用场景

- 把下载的网文 TXT 整理成可在 Word / WPS 中阅读、可点击目录的稿件；
- 生成 EPUB 放进手机、平板或 Kindle（配合 Calibre 转换）阅读；
- 校验一份转换结果是否完整保留了原文。
