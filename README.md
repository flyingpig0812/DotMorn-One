<h1 align="center">
  <img src="docs/assets/brand/banner-zh.svg" width="100%" alt="DotMorn One · 把知识变成行动，让 AI 参与其中。">
</h1>

<p align="center">
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/flyingpig0812/DotMorn-One?color=6554d9"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/flyingpig0812/DotMorn-One/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="#下载与安装"><img alt="Windows and Linux x64" src="https://img.shields.io/badge/x64-Windows%20%2F%20Linux-4059a8"></a>
  <a href="#技术架构"><img alt="Rust and Tauri 2" src="https://img.shields.io/badge/Rust-Tauri%202-363452"></a>
  <a href="#mcp"><img alt="MCP" src="https://img.shields.io/badge/MCP-30%20tools-0f8171"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-25774a"></a>
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="README_EN.md">English</a>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><strong>下载 Windows / Linux 版</strong></a>
  &nbsp; · &nbsp; <a href="docs/user-guide.md">使用手册</a>
  &nbsp; · &nbsp; <a href="CHANGELOG.md">更新日志</a>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/issues">反馈问题</a>
</p>

**写进笔记的待办，打开任务清单就能做。** 在清单里勾选完成，DotMorn One 会把结果写回原来的 Markdown 文件。点一下任务来源，就能回到当时的代码、讨论和决策。

DotMorn One 是开源的本地笔记与任务工作空间。选一个文件夹就能离线使用，无需注册。想让 AI 帮忙查资料时，可以通过 [MCP](#mcp) 把指定目录开放给 Codex、Claude Code 等工具。

![在《发布计划》写下待办，在任务清单搜索 SQL 并勾选，再从来源跳回已完成的原文](docs/assets/demos/note-to-task.gif)

*桌面实录 · 在《发布计划》里写下「核对文章里的 SQL 示例」，在任务清单完成它，再跳回第 16 行。*

## 为什么用 DotMorn One

**同一条待办，保留一份原文。** 开会时写在纪要里，排查问题时写在 SQL 旁边。保存后，打开「任务清单 → 笔记待办」就能集中处理。勾选后，用任意文本编辑器打开原文件，都能看到这处变化。

```diff
- - [ ] 核对文章里的 SQL 示例
+ - [x] 核对文章里的 SQL 示例
```

**只想记件事，也可以直接建任务。** 在「任务清单 → 收件箱」按 `Ctrl+N`，输入内容后回车。打开「仅独立任务」，就能暂时隐藏散落在笔记里的待办。清理收件箱里的已完成任务，也不会删掉会议记录中的勾选项。

**试一试**　从欢迎页创建示例笔记库，打开《接口排查》，再到「笔记待办」勾选「核对分页参数」。点击任务下方的文件名跳回原文，再点「任务清单」返回刚才的筛选位置。

## 安排今天，也保留原来的截止日

周五要发周刊，今天想先校对？把任务加入「今天计划」，截止日仍然是周五。需要改期时，在月历上拖到新日期。

![新建「发送本期周刊」，在看板拖动任务，再用月历调整另一条任务的截止日](docs/assets/demos/plan.gif)

| 想做的事 | 在哪里做 |
| --- | --- |
| 随时记下一件事 | 用全局快录或收件箱捕捉想法，为独立任务添加一级子任务、提醒和重复周期。 |
| 推进一个项目 | 在列表里筛选项目和优先级，切到看板按状态或项目分组。切换视图时保留筛选条件。 |
| 回顾最近的节奏 | 比较近两周完成量，查看连续天数、趋势和年度热力图。点选日期可查看任务明细。 |

[查看任务统计截图](docs/assets/screenshots/task-statistics.png) · [统计记录的计算与存储](docs/architecture/statistics.md)

<a id="mcp"></a>

## 让 AI 查到任务，也找到它的出处

> 列出今天到期和已经逾期的任务，按项目分组。读一下对应的笔记，给每项补充一句背景，附上来源文件。

DotMorn One 内置独立的本地 MCP 服务，提供 **30 个工具**。用只读权限就能查询任务、搜索笔记、追踪链接。需要写入时，可以单独允许新建笔记、追加内容或创建任务。

在「设置 → MCP 与 AI 工具」中，先选允许访问的目录，再启用服务、应用设置。检测客户端后可预览配置改动，确认后一键写入。支持 **Codex、Claude Code、Cursor、VS Code、Claude Desktop 和 Gemini CLI**。

![在示例库中检查只读权限、客户端配置，以及 tasks_today 和 notes_read 的真实调用记录](docs/assets/demos/mcp.gif)

*上图用隔离的 MCP 测试客户端查询到期任务，再读取来源笔记《搜索优化》。你可以在「调用记录」里核对工具名、路径和结果。*

> **权限提示**　MCP 默认关闭，首次启用默认只读。允许目录留空表示全库，已连接的客户端共用同一份授权。AI 客户端可能将检索结果发送给模型服务。退出桌面程序后客户端仍能启动服务，撤销访问需关闭「启用服务」并应用设置。

[查看 30 个工具、配置路径和恢复方法](docs/mcp/README.md)

## 从一段 SQL 找回整条排查思路

在《搜索优化》中写入 `[[索引设计]]`，点击链接就能打开《索引设计》。打开关系图谱，右键聚焦一篇笔记，查看它与性能基线、发布计划的联系。点击节点，继续编辑对应的文件。

![从发布计划打开关系图谱，聚焦搜索优化，再跳入笔记](docs/assets/demos/links.gif)

- **整理项目资料**　用[白板](docs/assets/screenshots/canvas.png)连接卡片。为笔记填写 YAML 属性后，在[数据库视图](docs/assets/screenshots/database.png)中按项目、状态或负责人浏览表格与卡片。
- **编写技术文档**　在即时预览、源码、分栏和阅读模式间切换。支持表格、公式、Mermaid、脚注和笔记片段嵌入。[打开 Markdown 示例](docs/examples/markdown-showcase.md)
- **处理代码和附件**　在本地排版 JSON 和 SQL。代码块可选择 MySQL、SQL Server、PostgreSQL、SQLite、Oracle 等语言。图片、PDF、Office 文档和源码可直接预览。
- **专注写作**　多标签、分屏和独立窗口方便对照资料。可选[浅色](docs/assets/screenshots/overview-light.png)、[深色](docs/assets/screenshots/overview-dark.png)、[浅紫](docs/assets/screenshots/overview-lavender.png)或跟随系统。按需开启系统托盘和登录启动。

<details>
<summary>看演示 · 输入 Markdown、预览高亮代码并切换 SQL 方言</summary>

![在深色主题下编辑 SQL 代码块并切换到 PostgreSQL](docs/assets/demos/sql.gif)

</details>

## 你的笔记库就是一个文件夹

新建一个库后，文件可以这样组织。笔记待办保留在各自的原文中，独立任务集中存放在收件箱文件里。

```text
MS工作室/
├── 发布计划.md
├── 搜索优化.md
├── 索引设计.md
├── DotMorn One 任务/
│   └── 收件箱.md
└── Assets/
    └── 查询计划.png
```

**本地保存**　打开文件夹后，文件树逐步出现，后台建立可重建的 SQLite FTS5 全文索引。底部状态栏可查看进度、暂停或取消。索引包含正文副本，也可以改用内存检索。[索引与隐私](docs/architecture/sqlite-index.md)

**按库选择同步方式**　默认仅保存在本地。已有同步盘就选外部同步文件夹，使用 NAS 可选 WebDAV，对象存储可选 S3 或 MinIO，想查看每次修改的差异可选 Git。[同步与冲突处理](docs/sync-guide.md)

**找回误操作**　用本地历史找回旧内容，从回收站恢复误删的文件。首次同步前，建议在「设置 → 本地历史与备份」中选一个库外目录，做一次完整备份。

## 显示语言

Windows 和 Linux 桌面端内置 **简体中文、繁體中文和 English**。按 `Ctrl+,` 打开「设置 → 外观与主题 → 显示语言」，选择语言即可预览。点击「保存设置」保留选择，按 `Esc` 取消。可离线切换，笔记、任务和文件名保持原文。

**[v0.15.0 更新说明](docs/releases/v0.15.0.md)** · 支持直接拖放文件到附件管理，改进 Excel 日期和合并单元格预览，导入任务 CSV 时可调整列顺序。

## 下载与安装

**[下载最新正式版](https://github.com/flyingpig0812/DotMorn-One/releases/latest)** · [所有发行包](https://github.com/flyingpig0812/DotMorn-One/releases) · [更新记录](CHANGELOG.md)

| 平台 | 怎么选 |
| --- | --- |
| Windows x64 | 日常使用选 `Setup.exe`。想直接体验可运行单文件 EXE，或完整解压 ZIP 后启动 `DotMorn One.exe`。需要 WebView2。 |
| Linux x64 | 在兼容 Ubuntu 22.04 及以上的桌面环境中安装 DEB，或给 AppImage 添加执行权限后运行。Wayland 全局快捷键取决于桌面门户与授权。 |

<details>
<summary>已有笔记库、旧版迁移与下载校验</summary>

- 已有 Markdown 或 Obsidian 库时，先打开副本核对附件、链接和任务。插件、工作区和复杂视图的兼容性需要单独确认。
- v0.13.1 及更早的 Electron 版请先退出旧程序并备份整个库，再[手动迁移](docs/releases/v0.14.1.md)。v0.14.0 用户可先升级到 v0.14.1。
- 在「设置 → 关于与更新」检查更新。Linux 用户校验后手动安装或替换文件。下载包可用 `Get-FileHash` 或 `sha256sum` 对照发行页的 `SHA256SUMS.txt`。更新清单使用 Ed25519 签名，Windows EXE 未提供 Authenticode 签名。

</details>

## 技术架构

**Rust + Tauri 2** 负责桌面宿主、文件读写、索引、同步和更新。Windows 使用 WebView2，Linux 使用 WebKitGTK。以 [v0.14.1](https://github.com/flyingpig0812/DotMorn-One/releases/tag/v0.14.1) 为例，Windows x64 安装包约 **8.6 MB**，单文件 EXE 约 **27 MB**。

[React 与 TypeScript 前端](apps/desktop/src/renderer)使用 CodeMirror 6 编辑 Markdown。[桌面宿主](apps/desktop/src-tauri)和[独立 MCP 服务](apps/mcp-server)共用 Rust 核心的笔记库读写规则。AI 客户端通过本机标准输入输出调用 MCP，无需部署额外服务器。

[架构总览](docs/architecture.md) · [桌面模块](docs/architecture/desktop-modules.md) · [后台任务](docs/architecture/background-tasks.md) · [更新协议](docs/architecture/updates.md)

## 本地构建

准备 Git、Node.js 24、npm、稳定版 Rust 和对应系统的 Tauri 构建依赖。Windows 需要 Visual Studio C++ 工具链和 WebView2，打包需 PowerShell 7。Linux 依赖见[双平台构建流程](.github/workflows/release.yml)。

```sh
git clone https://github.com/flyingpig0812/DotMorn-One.git
cd DotMorn-One
npm run bootstrap
npm run dev
```

在仓库根目录运行 `npm run typecheck`、`npm test` 和 `npm run test:native` 检查前端与 Rust 工作区。`npm run package` 按当前桌面系统打包。自行构建时默认不嵌入正式更新公钥，请从官方发行页手动更新。

## 参与贡献

补充或校对界面翻译时，请参阅[翻译维护指南](docs/development/internationalization.md)。

<p>
  <a href="https://github.com/flyingpig0812/DotMorn-One"><img alt="Stars" src="https://img.shields.io/github/stars/flyingpig0812/DotMorn-One"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/flyingpig0812/DotMorn-One/total"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotMorn-One"></a>
</p>

[报告缺陷](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=bug_report.md) · [建议功能](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=feature_request.md) · [参与贡献](CONTRIBUTING.md) · [私下报告安全问题](SECURITY.md)

本项目采用 [MIT 许可证](LICENSE)。提交问题和截图时请使用示例数据，避免泄露笔记或凭据。依赖许可见[第三方声明](THIRD_PARTY_NOTICES.md)。
