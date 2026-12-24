<p align="center">
  <img src="apps/desktop/public/dottask.svg" width="88" height="88" alt="DotTask">
</p>

<h1 align="center">DotTask</h1>

<p align="center">
  <strong>连接知识，付诸行动。</strong><br>
  本地优先的 Markdown 笔记与任务管理工具
</p>

<p align="center">
  <a href="https://github.com/flyingpig0812/DotTask/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/flyingpig0812/DotTask/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/flyingpig0812/DotTask/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/flyingpig0812/DotTask"></a>
  <a href="CHANGELOG.md"><img alt="Source 0.11.0" src="https://img.shields.io/badge/source-0.11.0-6754cc"></a>
  <a href="#快速开始"><img alt="Windows x64" src="https://img.shields.io/badge/platform-Windows%20x64-2563a5"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-12816a"></a>
</p>

<p align="center">
  <strong>简体中文</strong> · <a href="README_EN.md">English</a> &nbsp; | &nbsp;
  <a href="#快速开始">快速开始</a> · <a href="#核心功能">核心功能</a> · <a href="#mcp-与-ai-工具">MCP</a> · <a href="#windows-系统托盘">系统托盘</a> · <a href="#常见问题">常见问题</a> · <a href="#同步与备份">同步与备份</a> · <a href="#本地开发">本地开发</a> · <a href="#路线图">路线图</a> · <a href="#参与贡献">参与贡献</a>
</p>

在技术笔记里写下 `- [ ] 核对分页参数`，保存后就能在任务清单里看到它。勾选完成，DotTask 会更新原笔记。想回顾当时的查询语句？点击任务来源，就能跳回那条待办所在的行。

笔记和独立任务都保存在你选择的文件夹中。无需注册，离线可用，也可以用其他编辑器打开 Markdown 文件。

![浅紫主题下的星河周刊发布手记，含文件树、表格、待办与大纲](docs/assets/screenshots/overview-lavender.png)

## 快速开始

当前验证平台为 **Windows x64**。macOS、Linux、Android 和 iOS 仍处于[规划阶段](docs/cross-platform-roadmap.md)。

[查看 GitHub Releases](https://github.com/flyingpig0812/DotTask/releases) · [更新记录](CHANGELOG.md)

- **安装版（推荐）** 在 Releases 下载以 `-Setup.exe` 结尾的程序。选择可写的新目录或空目录，可选开始菜单及桌面快捷方式。重装沿用原目录。卸载前请完全退出并备份笔记。
- **单文件版** 在 [Releases](https://github.com/flyingpig0812/DotTask/releases) 下载 `DotTask-<版本>-win-x64.exe`，直接运行。
- **目录版** 完整解压后，保留同目录的资源和依赖，运行 `DotTask.exe`。
- **源码版** 如果 Releases 暂无适合的构建，可按下方步骤运行。

当前 Windows 构建未签名。可用 `Get-FileHash 文件名 -Algorithm SHA256` 与同一版本的 `SHA256SUMS.txt` 核对。升级前请从托盘完全退出旧版。

**从源码启动**　准备 Node.js 24、npm 和 Git。首次启动或打包需要获取对应版本的 Electron 运行时。

```sh
git clone https://github.com/flyingpig0812/DotTask.git
cd DotTask
npm run bootstrap
npm run dev
```

要自己生成单文件程序，在仓库根目录运行 `npm run portable`。首次构建的输出为 `apps/desktop/release/DotTask-<版本>-portable/DotTask.exe`。重复构建会保留旧程序，以终端打印的新路径为准。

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

## 大型笔记库

打开目录后，文件树逐步显示。点击底部进度可暂停、继续、取消或查看未处理文件。索引期间，搜索和任务列表可能只包含部分结果。「设置 → 索引与性能」可检查与重建索引。默认自动创建 SQLite 全文索引，无需手动执行 SQL。索引包含正文副本，可切换为内存检索。左下角笔记库菜单可关闭当前库或关闭并移除记录，原始文件保留。[后台任务](docs/architecture/background-tasks.md) · [索引与隐私](docs/architecture/sqlite-index.md)

## 核心功能

Windows 版可在「设置 → 关于与更新」选择手动或自动更新。下载完成后由用户确认安装。详见[更新与发布说明](docs/architecture/software-update.md)。

### 0.11.0 编辑与任务

选中文字后可以依次按 Ctrl+B、Ctrl+I 叠加粗体和斜体，再按一次取消对应格式。Ctrl+Shift+T 插入独占一行的 [TOC] 标记。工具栏的更多操作可生成静态目录，静态目录不会自动更新。设置中的 Markdown 页可配置目录层级、编号、折叠和渲染扩展。

阅读模式支持提示块、脚注、公式、Mermaid 图表和笔记片段嵌入。即时预览中双击渲染块正文可回到源码。保存笔记后任务清单会收到变更通知。详见[示例笔记](docs/examples/markdown-showcase.md)及[兼容性说明](docs/v0.11.0.md)。


| 使用场景 | 可以做什么 |
| --- | --- |
| 写技术笔记 | 在即时预览、源码、分栏和阅读模式之间切换。使用多标签页、今日笔记、模板、表格、图片和 PDF 预览。 |
| 整理代码 | 在代码块里选择语言，高亮显示语法，在本地排版 JSON 和 SQL。数据库脚本可选 MySQL、SQL Server、PostgreSQL、SQLite 和 Oracle 等。 |
| 安排任务 | 用列表、月历或看板查看任务，按项目、优先级和截止日期筛选。加入今天计划不会改动截止日期。独立任务支持子任务、重复和提醒。 |
| 组织知识库 | 用 `[[双向链接]]`、标签、全文搜索和关系图谱找回上下文。在白板上连接卡片，用 YAML 属性生成表格或卡片视图。 |
| 连接 AI 工具 | 在「设置 → MCP 与 AI 工具」管理 6 种客户端、按目录授权并查看调用记录。[MCP 使用指南](docs/mcp/README.md) |
| 调整工作区 | 选择浅色、深色、浅紫或跟随系统，调整字体、行高、编辑宽度、侧栏和工具条。 |

![按项目分组的任务看板，包含来自笔记和收件箱的任务](docs/assets/screenshots/task-board.png)

### 更多界面

截图来自 Windows 桌面版，使用虚构的「星河工作室」笔记库。应用内置的入门示例是《欢迎使用 DotTask》和《接口排查》。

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

下面是一个笔记库示例。新库中的独立任务写入 `DotTask 任务/收件箱.md`，正文待办保留在原笔记中。白板和数据库视图也保存在库内。

```text
我的笔记/
├── Daily/
│   └── 2026-12-23.md
├── 技术笔记/
│   └── 接口排查.md
├── DotTask 任务/
│   └── 收件箱.md
├── Assets/
│   └── 配图.png
├── 选题进度.base
└── 周刊工作流.canvas
```

</details>

## MCP 与 AI 工具

在 **设置 → MCP 与 AI 工具** 中，可以为 Codex、Claude Code、Cursor、VS Code、Claude Desktop 和 Gemini CLI 配置本地服务。DotTask 提供 30 个工具，客户端实际可用的操作取决于授权。

1. 打开示例库，启用服务，先保留**只读模式**。在「访问权限」填写允许访问的相对目录。允许列表留空表示整个库，排除规则优先。
2. 点击「应用 MCP 设置」并测试服务。在「客户端」检测并选择客户端，核对配置预览后确认。重载客户端，按提示完成信任确认。
3. 试着问「用 dottask 列出今天到期的任务，按项目分组，附上来源笔记」。在「调用记录」确认查询结果。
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

左下角「切换主题」可立即切换浅色、深色、浅紫或跟随系统。在 **设置 → 外观与编辑** 中可以先预览再保存。浅紫主题的标题栏与侧栏同色，当前标签页以白底突出显示。

<details>
<summary>查看浅色主题与编辑器设置</summary>

![浅色主题下的周刊发布手记](docs/assets/screenshots/overview-light.png)

![主题、编辑宽度、正文与代码字体设置](docs/assets/screenshots/appearance-settings.png)

</details>

## Windows 系统托盘

**默认点击主窗口 × 或按 Alt+F4 会隐藏窗口。** 双击托盘图标可恢复当前工作。要完全退出桌面应用，右键图标选择「退出 DotTask」。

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

默认仅保存在本地。打开 **设置 → 同步**，为当前笔记库选择一种方式。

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

## 常见问题

**免费吗？需要账户吗？** DotTask 使用 MIT 许可证。本地写作和任务管理无需注册。第三方同步和 AI 服务可能需要独立账户并收费。

**笔记和任务在哪里？** 笔记待办保留在原文，独立任务保存在所选库的 Markdown 文件中。移动程序不会带走笔记、偏好或本机历史。

**可以打开已有的 Obsidian 库吗？** 建议先复制一份库，再用「打开文件夹」检查 Markdown、附件和链接。插件、工作区和复杂视图的兼容性需要分别确认。

**如何迁移到新电脑？** 保存编辑并完全退出，备份整个库和附件。在新电脑上打开副本，核对任务与链接。用「设置 → 偏好迁移」迁移可导出的偏好，重新检查同步与 MCP 授权。

**如何停止后台运行？** 在「启动与退出」关闭开机自动启动并保存，从托盘退出。若还需要停止 AI 访问，另行禁用 MCP。

## 云端构建与发布

- 推送到 main 或向 main 提交 PR 时，CI 使用 Windows 和 Node.js 24 运行测试和构建。
- 在 [Windows Build](https://github.com/flyingpig0812/DotTask/actions/workflows/build.yml) 点击 Run workflow，选择 all、installer、portable 或 zip。默认运行测试，完成后可在该次运行的 Artifacts 下载，保留 7 天。
- 维护者先更新桌面版本、锁文件和 CHANGELOG.md，再推送对应标签（例如 `v0.11.0`）。版本校验、测试、打包和校验和检查通过后生成 Release 草稿。检查说明与附件后手动发布，公开下载入口才会生效。

- 同版重构仅由维护者在 main 手动运行 Draft Release，填写已发布标签。工作流核验版本、测试并上传带运行编号的临时附件，公开内容仅限可分发的正式产物。核对摘要后由维护者切换附件名和标签，保留旧包备份。

## 本地开发

<p>
  <a href="apps/desktop/package.json"><img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-334155"></a>
  <a href="apps/desktop/package.json"><img alt="React 19" src="https://img.shields.io/badge/React-19-087ea4"></a>
  <a href="apps/desktop/package.json"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/TypeScript-5.9-3178c6"></a>
</p>

桌面端用 React 和 CodeMirror 6 实现编辑界面，通过 Electron 预加载脚本调用 Node.js 文件服务。Vite 构建渲染进程，esbuild 构建主进程和预加载脚本。

| 目录 | 内容 |
| --- | --- |
| [apps/desktop](apps/desktop) | 桌面源码、静态资源、依赖锁文件、测试与 Windows 打包脚本 |
| [packages/core](packages/core) | 跨平台复用的重复任务规则和文本差异算法 |
| [tools/windows](tools/windows) | 源码归档及完整性校验 |
| [docs](docs) | 使用手册、技术架构和开发计划 |

在仓库根目录完成 `npm run bootstrap` 后运行以下命令。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck` | 检查 TypeScript 类型 |
| `npm test` | 运行自动化测试，含临时 Git 仓库用例 |
| `npm run build` | 类型检查并构建桌面端 |
| `npm run test:desktop` | 构建后，用临时库运行 Playwright 桌面冒烟测试 |
| `npm run benchmark:performance` | 构建后运行性能基准测试 |
| `npm run package` / `npm run portable` | 生成 Windows 程序目录或便携单文件 |
| `npm run release:inventory` | 检查已安装依赖及许可清单 |

## 路线图

- [x] Windows 系统托盘、三套主题及本地 MCP 服务。
- [x] Windows 桌面版、Markdown 编辑、独立任务和笔记待办。
- [ ] 验证移动端编辑体验、文件授权和冲突恢复，逐步提取共享业务逻辑。
- [ ] 验证本地全文索引在以下平台的兼容性： macOS、Linux、Android 和 iOS。
- [ ] 完成五端同步验证和自动化发布。插件扩展列入远期规划。

[工程架构](docs/architecture.md) · [五平台开发计划与原型验收](docs/cross-platform-roadmap.md)

## 参与贡献

<p>
  <a href="https://github.com/flyingpig0812/DotTask/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/flyingpig0812/DotTask?style=flat"></a>
  <a href="https://github.com/flyingpig0812/DotTask/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/flyingpig0812/DotTask"></a>
  <a href="https://github.com/flyingpig0812/DotTask/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotTask"></a>
</p>

欢迎[反馈缺陷](https://github.com/flyingpig0812/DotTask/issues/new?template=bug_report.md)、[提出功能建议](https://github.com/flyingpig0812/DotTask/issues/new?template=feature_request.md)或[参与代码评审](https://github.com/flyingpig0812/DotTask/pulls)。请附上系统版本、复现步骤和脱敏样例。提交改动前请阅读[贡献指南](CONTRIBUTING.md)。

安全问题请按[安全反馈规范](SECURITY.md)私下报告。请勿在公开讨论中上传真实笔记、账号凭据或完整配置。

## 致谢与许可

感谢 [Electron](https://www.electronjs.org/)、[React](https://react.dev/)、[CodeMirror](https://codemirror.net/)、[remark](https://remark.js.org/)、[Lucide](https://lucide.dev/) 和 [Playwright](https://playwright.dev/) 等开源项目。

DotTask 采用 [MIT 许可证](LICENSE)。其他组件的许可与来源见[第三方声明](THIRD_PARTY_NOTICES.md)。
