<p align="center">
  <img src="apps/desktop/public/dotmorn-one.svg" width="88" height="88" alt="DotMorn One">
</p>

<h1 align="center">DotMorn One</h1>

<p align="center">
  <strong>连接知识，付诸行动。</strong><br>
  开源、本地优先的 Markdown 笔记与任务管理工具
</p>

<p align="center">
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/flyingpig0812/DotMorn-One"></a>
  <a href="#快速开始"><img alt="Windows / Linux x64" src="https://img.shields.io/badge/platform-Windows%20%2F%20Linux%20x64-2563a5"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-12816a"></a>
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="README_EN.md">English</a> &nbsp; | &nbsp;
  <a href="#快速开始">快速开始</a> · <a href="#核心功能">核心功能</a> · <a href="#mcp-与-ai-工具">MCP 与 AI 工具</a> · <a href="#同步与备份">同步与备份</a> · <a href="#软件更新">软件更新</a> · <a href="#技术架构">技术架构</a> · <a href="#本地构建">本地构建</a> · <a href="#参与贡献">参与贡献</a>
</p>

在技术笔记里写下 `- [ ] 核对分页参数`，保存后就能在任务清单里看到它。勾选完成，DotMorn One 会更新原笔记。想回顾当时的查询语句？点击任务来源，就能跳回那条待办所在的行。

DotMorn One 把笔记、任务清单和知识图谱放在同一个工作空间。你可以用双向链接串起资料，在看板或月历中安排工作，也可以授权 Codex 等 AI 工具查询笔记和任务。

![浅紫主题下的星河周刊发布手记，含文件树、表格、待办与大纲](docs/assets/screenshots/overview-lavender.png)

## 设计理念

- **本地优先**　笔记和独立任务保存在你选择的文件夹中，离线可用，无需注册。
- **开放格式**　笔记和待办使用 Markdown，换一个文本编辑器也能继续工作。
- **自主授权**　MCP 默认关闭。启用后，你可以限定 AI 工具能读取的目录和允许执行的操作。
- **开源共享**　DotMorn One 采用 [MIT 许可证](LICENSE)，允许个人和商业使用、修改及分发。

## 快速开始

**[下载 v0.14.1 · Windows x64 / Linux x64](https://github.com/flyingpig0812/DotMorn-One/releases/tag/v0.14.1)**　[版本说明](docs/releases/v0.14.1.md) · [技术架构](#技术架构) · [实测数据](docs/development/0.14.0/REFACTOR.md)

**从 Electron 旧版迁移时请手动下载。** 先退出旧程序，备份笔记库和附件，再打开副本核对笔记和任务。不会自动导入旧版配置、历史、同步授权或 MCP 授权。确认库内容后再配置同步，避免两个客户端同时编辑。

| 平台 | 如何运行 |
| --- | --- |
| Windows x64 | 需要 WebView2。双击单文件 EXE 直接运行，或解压 ZIP 后启动 `DotMorn One.exe`。需要系统集成时选择 `-Setup.exe`。 |
| Linux x64 | 在兼容 Ubuntu 22.04+ 的桌面上用系统软件安装器打开 DEB，或给 AppImage 添加执行权限后运行。Wayland 全局快捷键取决于桌面门户和授权。 |

下载后用 PowerShell 的 `Get-FileHash` 或 Linux 的 `sha256sum` 对照同一版本的 `SHA256SUMS.txt`。更新清单的 Ed25519 签名与 Windows 程序的代码签名是两项独立检查。

### 用示例库试一次笔记待办

1. 在欢迎页点击 **创建示例笔记库**，选择保存位置，打开《接口排查》。
2. 切到 **任务清单 → 笔记待办**，勾选「核对分页参数」。
3. 回到《接口排查》，确认原文中的待办已完成。用其他文本编辑器打开 `接口排查.md` 也能看到同一处变化。

```diff
- - [ ] 核对分页参数 #项目/示例
+ - [x] 核对分页参数 #项目/示例
```

想直接记一件事？在 **任务清单 → 收件箱** 按 `Ctrl + N`，输入任务后按回车。切换到「仅独立任务」即可专注处理手动创建的事项。

[使用手册](docs/user-guide.md) · [同步指南](docs/sync-guide.md) · [更新记录](CHANGELOG.md)

## 核心功能

### Markdown 编辑器

选中文字后可以依次按 Ctrl+B、Ctrl+I 叠加粗体和斜体，再按一次取消对应格式。Ctrl+Shift+T 插入独占一行的 [TOC] 标记。工具栏的更多操作可生成静态目录，静态目录不会自动更新。设置中的 Markdown 页可配置目录层级、编号、折叠和渲染扩展。

阅读模式支持提示块、脚注、公式、Mermaid 图表和笔记片段嵌入。即时预览中双击渲染块正文可回到源码。保存笔记后任务清单会收到变更通知。详见[示例笔记](docs/examples/markdown-showcase.md)。

### 任务管理与知识库

| 使用场景 | 可以做什么 |
| --- | --- |
| 写技术笔记 | 在即时预览、源码、分栏和阅读模式之间切换。使用多标签页、今日笔记、模板、表格、图片和 PDF 预览。 |
| 复制与粘贴 | 即时预览复制纯文本，源码模式保留 Markdown 标记，并可将网页富文本、表格和制表符分隔的数据粘贴为 Markdown。按 `Ctrl+Shift+V` 粘贴纯文本。 |
| 整理代码 | 在代码块里选择语言，高亮显示语法，在本地排版 JSON 和 SQL。数据库脚本可选 MySQL、SQL Server、PostgreSQL、SQLite 和 Oracle 等。 |
| 安排任务 | 用列表、月历或看板查看任务，按项目、优先级和截止日期筛选。加入今天计划不会改动截止日期。独立任务支持子任务、重复和提醒。 |
| 任务统计 | 在「任务清单 → 统计」对比最近两周的完成量，查看连续天数、趋势图与热力图。按项目和来源筛选，点击日期查看明细。统计历史按库保存在本机。[统计规则](docs/user-guide.md#任务统计) |
| 组织知识库 | 用 `[[双向链接]]`、标签、全文搜索和关系图谱找回上下文。在白板上连接卡片。 |
| 浏览文件树 | 默认只显示文件夹和 Markdown 笔记。点击回形针显示或隐藏附件，右键选择 11 类文件中的任意组合。每个笔记库分别记住选择。「文件树选项」中也可筛选附件或新建数据库。 |
| 管理附件 | 拖入文件或粘贴到笔记，在列表和网格中按类型、大小、引用和重复内容查找。列表和网格随窗口高度调整，滚动附件时仍可使用上方的筛选栏。可预览图片、PDF、DOCX、XLSX、CSV、源码及 ZIP 目录，播放兼容的音视频。[使用说明](docs/user-guide.md#文件与附件) |
| 数据库视图 | 将笔记中的 YAML 属性显示为表格或卡片。例如，用项目、状态和负责人浏览同一组笔记。 |
| 连接 AI 工具 | 在「设置 → MCP 与 AI 工具」管理 6 种客户端、按目录授权并查看调用记录。[MCP 使用指南](docs/mcp/README.md) |
| 调整工作区 | 选择浅色、深色、浅紫或跟随系统，调整字体、行高、编辑宽度、侧栏和工具条。 |

![按项目分组的任务看板，包含来自笔记和收件箱的任务](docs/assets/screenshots/task-board.png)

### 更多界面

截图来自 Windows 桌面版，使用虚构的「星河工作室」笔记库。应用内置的入门示例是《欢迎使用 DotMorn One》和《接口排查》。

<details>
<summary>编辑器 · 深色主题、分栏预览与 SQL 代码块</summary>

![深色主题下的发布手记与文档大纲](docs/assets/screenshots/overview-dark.png)

![左侧编辑 Markdown，右侧预览同一篇阅读器设计笔记](docs/assets/screenshots/markdown-editor.png)

![在 MySQL 代码块中选择语言并查看高亮](docs/assets/screenshots/code-editor.png)

</details>

<details>
<summary>任务清单 · 截止日期、优先级与月历</summary>

![按日期排列的未完成任务，含项目与优先级](docs/assets/screenshots/task-list.png)

![月历中的任务安排与所选日期的详情](docs/assets/screenshots/task-calendar.png)

</details>

<details>
<summary>知识库 · 关系图谱、白板与数据库视图</summary>

![按目录分组的笔记和链接](docs/assets/screenshots/knowledge-graph.png)

![白板上从选题到读者回访的六步流程](docs/assets/screenshots/canvas.png)

![从笔记属性汇总选题、负责人和进度](docs/assets/screenshots/database.png)

</details>

<details>
<summary>常用快捷键与笔记库目录</summary>

| 快捷键 | 操作 |
| --- | --- |
| `Ctrl + N` | 在笔记区新建笔记，在任务区新建任务 |
| `Ctrl + O` / `Ctrl + P` | 打开或搜索笔记 |
| `Ctrl + S` | 保存当前文件 |
| `Ctrl + T` / `Ctrl + W` | 新建或关闭标签页 |
| `Ctrl + F` / `Ctrl + H` | 在当前笔记中查找或替换 |
| `Ctrl + Alt + G` | 跳到指定行 |
| `Ctrl + ,` | 打开设置 |

下面是一个笔记库示例。新库中的独立任务写入 `DotMorn One 任务/收件箱.md`，正文待办保留在原笔记中。白板和数据库视图也保存在库内。

```text
我的笔记/
├── Daily/
│   └── 2026-12-23.md
├── 技术笔记/
│   └── 接口排查.md
├── DotMorn One 任务/
│   └── 收件箱.md
├── Assets/
│   └── 配图.png
├── 选题进度.base
└── 周刊工作流.canvas
```

</details>

## 大型笔记库

打开目录后，文件树逐步显示。点击底部进度可暂停、继续、取消或查看未处理文件。索引期间，搜索和任务列表可能只包含部分结果。「设置 → 索引与性能」可检查与重建索引。默认自动创建 SQLite 全文索引，无需手动执行 SQL。索引包含正文副本，可切换为内存检索。左下角笔记库菜单可关闭当前库或关闭并移除记录，原始文件保留。[后台任务](docs/architecture/background-tasks.md) · [索引与隐私](docs/architecture/sqlite-index.md)

## MCP 与 AI 工具

在 **设置 → MCP 与 AI 工具** 中，可以为 Codex、Claude Code、Cursor、VS Code、Claude Desktop 和 Gemini CLI 配置本地服务。DotMorn One 提供 30 个工具，客户端实际可用的操作取决于授权。

1. 打开示例库，启用服务，先保留**只读模式**。在「访问权限」填写允许访问的相对目录。允许列表留空表示整个库，排除规则优先。
2. 点击「应用 MCP 设置」并测试服务。在「客户端」检测并选择客户端，核对配置预览后确认。重载客户端，按提示完成信任确认。
3. 试着问「用 dotmorn-one 列出今天到期的任务，按项目分组，附上来源笔记」。在「调用记录」确认查询结果。
4. 需要写入时再开放所需权限。例如授权新建笔记后，可以要求「根据采访提纲，在周刊目录新建一篇采访纪要，保留原文」。

> MCP 默认关闭。所有连接共用同一份授权。AI 客户端可能将检索结果发送给模型服务。即使退出桌面应用，客户端仍可按需启动独立服务。要停止授权，请关闭「启用服务」并应用设置。

[查看配置、备份恢复和全部工具](docs/mcp/README.md)

<details>
<summary>查看访问权限、客户端检测和示例库调用记录</summary>

![只读模式允许读取笔记与链接、查询任务和项目](docs/assets/screenshots/mcp-settings.png)

![隔离环境中的六种客户端配置入口](docs/assets/screenshots/mcp-clients.png)

![星河工作室示例库的四次只读调用](docs/assets/screenshots/mcp-audit.png)

</details>

## 个性化设置

设置分为常规、编辑器、文件与数据、连接与扩展、系统五组。在「工作区布局」管理标签恢复和分屏，在「编辑器设置」调整字体、字号、行高和正文宽度，在「Markdown」选择新建代码块的默认语言。

左下角「切换主题」可立即切换浅色、深色、浅紫或跟随系统。在 **设置 → 外观与主题** 中可以先预览再保存。浅紫主题的标题栏与侧栏同色，当前标签页以白底突出显示。

<details>
<summary>查看浅色主题与编辑器设置</summary>

![浅色主题下的周刊发布手记](docs/assets/screenshots/overview-light.png)

![主题、编辑宽度、正文与代码字体设置](docs/assets/screenshots/appearance-settings.png)

</details>

## Windows 系统托盘

安装版启动时会检查并修正本程序的开始菜单、桌面和到期提醒快捷方式图标。主窗口和独立笔记窗口在不同缩放比例的显示器之间移动时，会自动刷新任务栏图标。

**默认点击主窗口 × 或按 Alt+F4 会隐藏窗口。** 双击托盘图标可恢复当前工作。要完全退出桌面应用，右键图标选择「退出 DotMorn One」。

| 操作 | 效果 |
| --- | --- |
| 单击图标 | 隐藏当前聚焦的主窗口，或将窗口带到前台 |
| 悬停或右键 | 查看当前库的今日待办、逾期数量和同步状态 |
| 右键快捷菜单 | 新建笔记、添加任务、打开今日笔记、筛选任务或进入同步流程 |

在 **设置 → 启动与退出** 选择「直接退出程序」或「隐藏到系统托盘」，然后保存。关闭托盘图标后只能直接退出。最小化、退出确认、后台提醒和自动同步可单独设置。开机启动默认关闭，启用后可选择静默启动。

<details>
<summary>查看托盘菜单与关闭方式</summary>

![系统托盘右键菜单](docs/assets/screenshots/system-tray.png)

![启动与退出中的关闭行为单选项](docs/assets/screenshots/startup-settings.png)

</details>

## 同步与备份

默认仅保存在本地。打开 **设置 → 数据同步**，为当前笔记库选择一种方式。

| 方式 | 适用场景 |
| --- | --- |
| 仅本地存储 | 离线写作，无需服务端 |
| 外部同步文件夹 | 已有同步盘客户端，由它负责传输及冲突文件 |
| WebDAV | 使用 NAS 或自建服务，为笔记库分配独立目录 |
| S3 兼容对象存储 | 使用 MinIO 或其他兼容服务，指定存储桶和专用前缀 |
| Git | 使用本机 Git 管理提交、差异和历史版本，笔记库使用独立仓库 |

> **首次同步前请备份。** 先用测试库核对服务兼容性和传输范围，确认冲突及删除项。应用提供自动保存、本地草稿、写入前历史和回收站。整库自动备份默认关闭，建议在「设置 → 本地历史与备份」选择库外目录。

[配置与冲突处理](docs/sync-guide.md) · [同步实现](docs/sync-architecture.md)

<details>
<summary>查看 WebDAV 设置示例</summary>

![设置中选择 WebDAV 的界面，未连接服务](docs/assets/screenshots/sync-settings.png)

</details>

## 软件更新

在「设置 → 关于与更新」查看当前包类型。配置了验证公钥的发行包可检查原生更新。Windows 和 Linux 共用 `dotmorn-one.json` 和 `dotmorn-one.json.sig`。客户端校验签名后按平台、架构和安装方式选包，再核对大小和 SHA-256。

从 v0.14.0 起维护 Tauri 桌面版。v0.14.0 用户可先升级到 v0.14.1，此版保留旧清单供过渡。更早的 Electron 版本已停止维护，请先备份整个笔记库和附件，再[手动迁移](docs/releases/v0.14.1.md)。详见[更新协议](docs/architecture/updates.md)。

本地默认构建不嵌入正式更新公钥，使用官方发布页手动下载。

## 常见问题

**免费吗？需要账户吗？** DotMorn One 使用 MIT 许可证。本地写作和任务管理无需注册。第三方同步和 AI 服务可能需要独立账户并收费。

**笔记和任务在哪里？** 笔记待办保留在原文，独立任务保存在所选库的 Markdown 文件中。移动程序不会带走笔记、偏好或本机历史。

**可以打开已有的 Obsidian 库吗？** 建议先复制一份库，再用「打开文件夹」检查 Markdown、附件和链接。插件、工作区和复杂视图的兼容性需要分别确认。

**如何迁移到新电脑？** 保存编辑并完全退出，备份整个库和附件。在新电脑上打开副本，核对任务与链接。用「设置 → 偏好迁移」迁移可导出的偏好，重新检查同步与 MCP 授权。

**如何停止后台运行？** 在「启动与退出」关闭开机自动启动并保存，从托盘退出。若还需要停止 AI 访问，另行禁用 MCP。

## 技术架构

<p>
  <a href="apps/desktop/src-tauri/Cargo.toml"><img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-334155"></a>
  <a href="apps/desktop/package.json"><img alt="React 19" src="https://img.shields.io/badge/React-19-087ea4"></a>
  <a href="apps/desktop/package.json"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/TypeScript-5.9-3178c6"></a>
</p>

**桌面宿主从 Electron 迁移到了 Tauri 2。** Windows 使用 WebView2，Linux 使用 WebKitGTK。两个平台复用同一套 React 19 + TypeScript 工作台和 CodeMirror 6 编辑器。发布包使用系统 WebView，用户无需另装 Node.js。Node.js 仍用于源码构建和自动化测试。

```mermaid
flowchart TB
    UI["React 19 · TypeScript · CodeMirror 6"] --> API["Platform API"]
    API -->|IPC| Host["Tauri 2 · WebView2 / WebKitGTK"]
    Host --> Core["dotmorn-core"]
    Host --> Updater["dotmorn-update"]
    AI["AI 客户端"] -->|stdio| MCP["dotmorn-mcp"]
    MCP --> Core
    Core --> Vault["dotmorn-vault"]
    Core --> Index["dotmorn-index"]
    Core --> Sync["dotmorn-sync"]
    Core --> Storage["dotmorn-storage"]
    Vault --> Files["Markdown · 附件"]
    Index --> FTS["SQLite FTS5 / 内存检索"]
    Sync --> Remote["Git · WebDAV · S3"]
```

### 一次编辑如何保存

在任务清单里勾选笔记待办时，工作台通过平台接口把笔记库、文件路径、修订和任务位置交给 Rust。核心服务校验当前会话和访问范围，文件模块取得写锁后复核原始内容、保存历史，再通过同目录临时文件替换原文。成功后刷新索引和任务视图。外部编辑导致修订变化时，客户端保留当前内容并提示处理冲突。

### 模块职责

| 入口 | 负责什么 |
| --- | --- |
| [工作台](apps/desktop/src/renderer/app) · [功能模块](apps/desktop/src/renderer/features) | `AppShell` 组装窗口，`useWorkbench` 协调会话、文档、导航与操作。编辑、任务、设置、白板、统计等按功能维护 |
| [公共控件](apps/desktop/src/renderer/ui) · [通用方法](apps/desktop/src/renderer/lib) · [共享规则](apps/desktop/src/shared) | 复用弹层、选择、确认、格式化、下载与错误转换。边界测试检查反向引用和同步循环 |
| [平台接口](apps/desktop/src/platform) · [Tauri 宿主](apps/desktop/src-tauri) | 具名命令与事件连接前端和 Rust。系统窗口、托盘、快捷键及启动行为按平台实现 |
| [核心服务](crates/dotmorn-core) · [文件服务](crates/dotmorn-vault) | 会话、库权限、Markdown 解析、任务写入、附件、历史和冲突保护 |
| [索引](crates/dotmorn-index) · [存储](crates/dotmorn-storage) | 分批扫描、文件监听、全文检索和本地记录。SQLite 自动初始化，禁用持久化时可使用内存检索 |
| [同步](crates/dotmorn-sync) · [更新](crates/dotmorn-update) | 同步按比较、计划、执行分阶段处理。原生更新按平台校验清单签名和下载文件 |
| [独立 MCP 服务](apps/mcp-server) | AI 客户端通过 stdio 启动 Rust 服务，复用笔记库读写规则并检查授权。关闭桌面窗口后也能由客户端启动 |

[工程结构](docs/architecture.md) · [桌面模块开发指南](docs/architecture/desktop-modules.md) · [双平台回归与性能数据](docs/development/0.14.0/REFACTOR.md) · [贡献指南](CONTRIBUTING.md)

## 本地构建

**从源码启动**　准备 Node.js 24、npm、Git、稳定版 Rust 及对应系统的 Tauri 构建环境。Windows 需要 Visual Studio C++ 工具链、WebView2 及用于打包的 PowerShell 7。Linux 依赖见 [Linux 构建步骤](.github/workflows/native.yml)。

```sh
git clone https://github.com/flyingpig0812/DotMorn-One.git
cd DotMorn-One
npm run bootstrap
npm run dev
```

Windows 下 `npm run package` 会在独立的 `output/windows-*/assets/` 中生成安装包、ZIP 和可直接运行的 EXE。

在仓库根目录完成 `npm run bootstrap` 后运行以下命令。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 检查 TypeScript 类型 |
| `npm test` | 运行自动化测试，含临时 Git 仓库用例 |
| `npm run build` / `npm run test:native` | 构建 Tauri 程序 / 验证 Rust 工作区 |
| `npm run test:desktop` | Windows 构建后，以临时库验证 WebView2 |
| `npm run test:windows` | 串行验证 25 组 WebView2 场景及两组 MCP 测试，需要可交互的测试桌面 |
| `bash tools/linux/build-jammy.sh` | Linux x64 主机使用 Docker 在 Ubuntu 22.04 中构建 DEB 和 AppImage，检查 glibc 兼容性。已在 22.04 构建环境内可用 `npm run package:linux`，见[构建说明](.github/workflows/native.yml) |
| `python3 tools/linux/collect.py` | 将 `BUNDLE_DIR` 设为本次 `release/bundle` 的绝对路径，检查架构、包格式与版本，生成 `preview` 目录和校验文件 |
| `npm run package` | 按当前桌面系统打包 |
| `npm run release:inventory` | 检查已安装依赖及许可清单 |

## 参与贡献

<p>
  <a href="https://github.com/flyingpig0812/DotMorn-One/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/flyingpig0812/DotMorn-One?style=flat"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/flyingpig0812/DotMorn-One"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotMorn-One"></a>
</p>

欢迎[反馈缺陷](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=bug_report.md)、[提出功能建议](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=feature_request.md)或[参与代码评审](https://github.com/flyingpig0812/DotMorn-One/pulls)。请附上系统版本、复现步骤和脱敏样例。提交改动前请阅读[贡献指南](CONTRIBUTING.md)。

安全问题请按[安全反馈规范](SECURITY.md)私下报告。请勿在公开讨论中上传真实笔记、账号凭据或完整配置。

也欢迎改进文档、分享使用示例或提交 Pull Request。如果 DotMorn One 对你有帮助，欢迎在 GitHub 上为项目点亮一颗 Star。

## 致谢与许可

感谢 [Tauri](https://tauri.app/)、[Rust](https://www.rust-lang.org/)、[React](https://react.dev/)、[CodeMirror](https://codemirror.net/)、[remark](https://remark.js.org/)、[Lucide](https://lucide.dev/) 和 [Playwright](https://playwright.dev/) 等开源项目。

DotMorn One 采用 [MIT 许可证](LICENSE)。分发软件副本或实质性部分时，请保留原版权声明和许可声明。其他组件的许可与来源见[第三方声明](THIRD_PARTY_NOTICES.md)。
