<p align="center">
  <img src="apps/desktop/public/dotmorn-one.svg" width="88" height="88" alt="DotMorn One">
</p>

<h1 align="center">DotMorn One</h1>

<p align="center">
  <strong>Connect ideas. Take action.</strong><br>
  Open-source, local-first Markdown notes and task management
</p>

<p align="center">
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/flyingpig0812/DotMorn-One"></a>
  <a href="#quick-start"><img alt="Windows / Linux x64" src="https://img.shields.io/badge/platform-Windows%20%2F%20Linux%20x64-2563a5"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-12816a"></a>
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong> &nbsp; | &nbsp;
  <a href="#quick-start">Quick start</a> · <a href="#features">Features</a> · <a href="#mcp-and-ai-clients">MCP and AI clients</a> · <a href="#sync">Sync</a> · <a href="#software-updates">Software updates</a> · <a href="#architecture">Architecture</a> · <a href="#local-build">Local build</a> · <a href="#contributing">Contributing</a>
</p>

Write `- [ ] Check pagination` next to a query in a note and save it. The task appears in your task list. Check it off there and DotMorn One updates the original Markdown file. Click the source to jump back to the line that explains why the task matters.

DotMorn One brings notes, tasks and a knowledge graph into one workspace. Connect sources with wiki links, schedule work on a board or calendar, and give AI clients such as Codex access to selected notes and tasks.

![Lavender theme with weekly publication notes, a file tree, table, checklist and outline](docs/assets/screenshots/overview-lavender.png)

## Design principles

- **Local first.** Keep notes and standalone tasks in a folder you choose. Work offline without an account.
- **Open formats.** Notes and tasks use Markdown, so you can edit them with another text editor.
- **Explicit access.** MCP is off by default. Choose which folders AI clients can read and which actions they can perform.
- **Open source.** The [MIT license](LICENSE) allows personal and commercial use, modification and redistribution.

## Quick start

**[Download v0.14.1 for Windows x64 and Linux x64](https://github.com/flyingpig0812/DotMorn-One/releases/tag/v0.14.1)** · [Release notes](docs/releases/v0.14.1.md) · [Architecture](#architecture) · [Test results](docs/development/0.14.0/REFACTOR.md)

Download this release manually when moving from Electron. Exit any older client, back up the vault and attachments, then open a copy. Verify notes and tasks before enabling sync. Settings, history, sync credentials and MCP permissions are not imported. Avoid editing the same vault with both clients.

| Platform | How to run |
| --- | --- |
| Windows x64 | Requires WebView2. Open the standalone EXE, extract the ZIP and run `DotMorn One.exe`, or run `-Setup.exe` for desktop integration. |
| Linux x64 | On a compatible Ubuntu 22.04+ desktop, open the DEB in your package manager or make the AppImage executable and launch it. Wayland shortcuts require portal support and permission. |

Compare the download to the matching SHA256SUMS.txt using PowerShell Get-FileHash or Linux sha256sum. Ed25519 update signatures and Windows code signing are separate checks.

### Try a task in the sample vault

The current interface and sample notes are in Chinese. The labels below match the app.

1. Choose **创建示例笔记库** (Create sample vault), pick a folder and open **接口排查** (API troubleshooting).
2. Go to **任务清单 → 笔记待办** (Tasks → Tasks from notes) and check **核对分页参数** (Check pagination).
3. Return to the note or open `接口排查.md` in a text editor. The checkbox has changed in the original file.

```diff
- - [ ] 核对分页参数 #项目/示例
+ - [x] 核对分页参数 #项目/示例
```

To capture a task without writing a note, open **任务清单 → 收件箱** (Tasks → Inbox), press `Ctrl + N`, type the task and press Enter. Select **仅独立任务** to focus on standalone tasks.

[User guide](docs/user-guide.md) · [Sync guide](docs/sync-guide.md) · [Changelog](CHANGELOG.md) (in Chinese)

## Features

### Markdown editor

Combine bold and italic on the same selection with Ctrl+B and Ctrl+I. Press Ctrl+Shift+T to insert a dynamic table of contents, or generate a static list from the toolbar. Markdown settings control heading levels, numbering and rendering. Reading mode supports callouts, KaTeX, Mermaid and single-level note embeds. Saved note changes notify the task list. See the [sample note](docs/examples/markdown-showcase.md).

### Tasks and knowledge management

| Workflow | What you can do |
| --- | --- |
| Write notes | Switch between live preview, source, split and reading modes. Use tabs, daily notes, templates, tables, images and PDF previews. |
| Copy and paste | Copy plain text in live preview or preserve Markdown formatting in source mode. In source mode, paste rich text, HTML tables and tab-separated rows as Markdown. Press `Ctrl+Shift+V` to paste plain text. |
| Keep code examples | Set a language for each fenced block, highlight syntax and format JSON and SQL locally. SQL options include MySQL, SQL Server, PostgreSQL, SQLite and Oracle. |
| Plan work | Filter a list, calendar or board by project, priority and due date. Adding a task to today's plan leaves the due date intact. Use subtasks, recurring inbox tasks and reminders. |
| Task statistics | Compare the last seven days with the previous seven, track streaks and explore trends and a heatmap. Filter by project or source and select a day for details. History stays on this device, separately for each vault. [Guide in Chinese](docs/user-guide.md#任务统计) |
| Connect ideas | Follow `[[wiki links]]`, tags, search results and graph connections. Link cards on a canvas. |
| File tree | By default, the tree shows folders and Markdown notes. Click the paperclip to show or hide attachments. Right-click it to choose any of 11 file types. Each vault remembers its selection. The file tree menu also includes attachment filters and database creation. |
| Attachments | Drop files into notes or paste them. Browse a list or grid by type, size, references and duplicates. Both views expand to fit the window and keep filters accessible as you scroll. Preview images, PDFs, DOCX, XLSX, CSV, source files and ZIP listings. Play compatible audio and video. [Guide in Chinese](docs/user-guide.md#文件与附件) |
| Database views | Display YAML properties as a table or cards. Browse the same notes by project, status or owner. |
| Connect AI clients | Enable local MCP in Settings, grant folder access, and configure Codex, Claude Code, Cursor, VS Code, Claude Desktop or Gemini CLI. [MCP guide](docs/mcp/README.md) |
| Adjust the workspace | Choose Light, Dark or Lavender, or follow the system theme. Customize fonts, line height, editor width, sidebars and toolbar. |

![Project board showing tasks from notes and the inbox](docs/assets/screenshots/task-board.png)

### More screenshots

These Windows screenshots show a fictional editorial team. The built-in sample vault contains two different notes, **欢迎使用 DotMorn One** and **接口排查**.

<details>
<summary>Editor · dark theme, split preview and SQL blocks</summary>

![Release notes and outline in dark mode](docs/assets/screenshots/overview-dark.png)

![Markdown source and rendered reading guide side by side](docs/assets/screenshots/markdown-editor.png)

![Editing a highlighted MySQL query with the language selector](docs/assets/screenshots/code-editor.png)

</details>

<details>
<summary>Tasks · due dates, priorities and calendar</summary>

![Open tasks sorted by date with project and priority labels](docs/assets/screenshots/task-list.png)

![Monthly calendar with tasks for the selected date](docs/assets/screenshots/task-calendar.png)

</details>

<details>
<summary>Knowledge base · graph, canvas and database view</summary>

![Linked notes grouped by folder](docs/assets/screenshots/knowledge-graph.png)

![Six linked cards tracing an editorial workflow](docs/assets/screenshots/canvas.png)

![A table of article topics, owners and progress drawn from note properties](docs/assets/screenshots/database.png)

</details>

<details>
<summary>Keyboard shortcuts and vault layout</summary>

| Shortcut | Action |
| --- | --- |
| `Ctrl + N` | Create a note or a task in the active workspace |
| `Ctrl + O` / `Ctrl + P` | Open or search notes |
| `Ctrl + S` | Save the current file |
| `Ctrl + T` / `Ctrl + W` | Open or close a tab |
| `Ctrl + F` / `Ctrl + H` | Find or replace text in the current note |
| `Ctrl + Alt + G` | Go to a line |
| `Ctrl + ,` | Open settings |

In a new vault, standalone tasks go into `DotMorn One 任务/收件箱.md`. Tasks written in notes stay in their original files. Canvas and database views live alongside your notes.

```text
My notes/
├── Daily/
│   └── 2026-12-23.md
├── Engineering/
│   └── 接口排查.md
├── DotMorn One 任务/
│   └── 收件箱.md
├── Assets/
│   └── figure.png
├── Topics.base
└── Workflow.canvas
```

</details>

## Large libraries

Browse files while indexing continues. Open the status bar progress indicator to pause, resume, cancel or inspect skipped files. Search and task results can be incomplete during indexing. DotMorn One automatically creates a local SQLite full-text index containing a copy of note text. No SQL setup is required. You can disable persistent indexing in Settings. Close a library from the lower-left menu to stop background jobs. Removing a recent entry preserves the files. See [index privacy](docs/architecture/sqlite-index.md).

## MCP and AI clients

Open **设置 → MCP 与 AI 工具** to configure Codex, Claude Code, Cursor, VS Code, Claude Desktop or Gemini CLI. DotMorn One provides 30 tools. Permissions determine which operations are available.

1. Enable the service on a sample vault. Start in **read-only mode**. Under 访问权限, enter allowed folders relative to the vault. An empty allowlist covers the entire vault. Exclusions take precedence.
2. Select 应用 MCP 设置 and test the service. Under 客户端, detect clients, review the proposed configuration and confirm. Reload the client and review any trust prompt.
3. Ask “Use dotmorn-one to list tasks due today by project and include their source notes.” Check 调用记录 to verify the calls.
4. Grant write permissions only when needed. With note creation enabled, try “Create an interview summary in the weekly folder from the interview outline. Leave the original intact.”

> MCP is off by default. All connected clients share the same permissions. Clients may send retrieved content to a model provider. They can start the independent service even after the desktop app exits. To revoke access, turn off 启用服务 and apply the change.

[Configuration, recovery and tool reference in Chinese](docs/mcp/README.md)

<details>
<summary>Permissions, client detection and example calls</summary>

![Read-only access to notes, links, tasks and projects](docs/assets/screenshots/mcp-settings.png)

![Six client configuration options in an isolated profile](docs/assets/screenshots/mcp-clients.png)

![Four read-only calls in the sample vault](docs/assets/screenshots/mcp-audit.png)

</details>

## Personalization

Settings are grouped into General, Editor, Files and Data, Connections and Extensions, and System. Use 工作区布局 for tab and split-pane restoration, 编辑器设置 for fonts, line height and reading width, and Markdown for the default code block language.

Use 切换主题 to switch immediately between Light, Dark, Lavender and the system theme. Preview changes in **设置 → 外观与主题** before saving. Lavender uses matching title and sidebar colors with a white active tab.

<details>
<summary>Light theme and editor preferences</summary>

![Publication notes in Light mode](docs/assets/screenshots/overview-light.png)

![Theme, editor width and font preferences](docs/assets/screenshots/appearance-settings.png)

</details>

## Windows system tray

At startup, the installed app checks its Start menu, desktop and reminder shortcuts for outdated icons. The main window and detached notes refresh their taskbar icons when moved between monitors with different display scales.

**Closing the main window with × or Alt+F4 hides it by default.** Double-click the tray icon to resume work. To exit the desktop app, right-click and select 退出 DotMorn One.

| Action | Result |
| --- | --- |
| Single-click | Hide the focused main window or bring it to the front |
| Hover or right-click | Check tasks due today, overdue counts and sync status |
| Right-click menu | Create notes or tasks, open today's note, filter tasks or start a sync review |

In **设置 → 启动与退出**, select 直接退出程序 (exit) or 隐藏到系统托盘 (hide), then save. Disabling the tray selects exit. Configure minimize behavior, exit confirmation, background reminders and automatic sync separately. Login startup is off by default and can be set to start silently.

<details>
<summary>Tray menu and close behavior</summary>

![Tray menu](docs/assets/screenshots/system-tray.png)

![Close behavior under Startup and exit](docs/assets/screenshots/startup-settings.png)

</details>

## Sync

Storage is local by default. Choose one method per vault in **设置 → 数据同步** (Settings → Sync).

| Method | When to use it |
| --- | --- |
| Local only | Work offline without a server |
| Externally synced folder | Let an existing desktop sync client handle transfers and conflict files |
| WebDAV | Use a dedicated folder on a NAS or a self-hosted service |
| S3-compatible storage | Use a bucket and a dedicated prefix on MinIO or a compatible service |
| Git | Use the local Git executable to manage changes, commits and history in a separate vault repository |

> **Back up your vault before the first sync.** Test your provider and transfer scope in a disposable vault. Review conflicts and deletions. DotMorn One supports autosave, local drafts, pre-write history and trash. Automatic full backups are off by default. Choose a backup location outside the vault in **设置 → 本地历史与备份**.

[Setup and conflicts](docs/sync-guide.md) · [Sync architecture](docs/sync-architecture.md)

<details>
<summary>View the WebDAV settings</summary>

![Selecting WebDAV in Settings before connecting a service](docs/assets/screenshots/sync-settings.png)

</details>

## Software updates

Check the current package in 设置 → 关于与更新. Release builds with a verification key can check the native update feed. Windows and Linux share `dotmorn-one.json` and `dotmorn-one.json.sig`. After verifying the signature, the client selects a package by platform, architecture and installation type, then checks its size and SHA-256.

Support starts with the Tauri desktop release v0.14.0. Users of that version can update to v0.14.1 through its transition feeds. Earlier Electron releases are retired. Back up your entire vault and attachments before [migrating manually](docs/releases/v0.14.1.md). See the [update protocol](docs/architecture/updates.md).

Default local builds omit the production verification key. Download those updates manually from Releases.

## FAQ

**Is DotMorn One free?** The MIT-licensed desktop app works offline without an account. Third-party sync and AI providers may require an account or charge fees.

**Where is my data?** Tasks from notes stay in their original Markdown files. Standalone tasks also live in the vault. Moving the executable does not move your vault, preferences or local history.

**Can I open an Obsidian vault?** Try a copy first. Check Markdown, attachments and links before relying on it. Plugins, workspace state and advanced views may behave differently.

**How do I move to another computer?** Save, quit and back up the entire vault including attachments. Open a copy on the new computer, check tasks and links, transfer supported preferences via 设置 → 偏好迁移, then review sync and MCP access.

**How do I stop background activity?** Disable login startup under 启动与退出, save and exit from the tray. Disable MCP separately to stop AI access.

## Architecture

<p>
  <a href="apps/desktop/src-tauri/Cargo.toml"><img alt="Tauri 2" src="https://img.shields.io/badge/Tauri-2-334155"></a>
  <a href="apps/desktop/package.json"><img alt="React 19" src="https://img.shields.io/badge/React-19-087ea4"></a>
  <a href="apps/desktop/package.json"><img alt="TypeScript 5.9" src="https://img.shields.io/badge/TypeScript-5.9-3178c6"></a>
</p>

**The desktop host moved from Electron to Tauri 2.** Windows uses WebView2 and Linux uses WebKitGTK. Both run the same React 19, TypeScript and CodeMirror 6 workbench. Packaged builds require no separate Node.js installation. Contributors still use Node.js to build and test the frontend.

```mermaid
flowchart TB
    UI["React 19 · TypeScript · CodeMirror 6"] --> API["Platform API"]
    API -->|IPC| Host["Tauri 2 · WebView2 / WebKitGTK"]
    Host --> Core["dotmorn-core"]
    Host --> Updater["dotmorn-update"]
    AI["AI client"] -->|stdio| MCP["dotmorn-mcp"]
    MCP --> Core
    Core --> Vault["dotmorn-vault"]
    Core --> Index["dotmorn-index"]
    Core --> Sync["dotmorn-sync"]
    Core --> Storage["dotmorn-storage"]
    Vault --> Files["Markdown · Attachments"]
    Index --> FTS["SQLite FTS5 / In-memory search"]
    Sync --> Remote["Git · WebDAV · S3"]
```

When you complete a task in a note, the UI passes the vault, path, revision and task position through a named command. Rust checks access and verifies the original text under a write lock, saves history and replaces the file via a temporary file in the same directory. The index and task list then refresh. A revision mismatch prompts you to resolve the conflict.

The [workbench](apps/desktop/src/renderer/app) coordinates documents and navigation across [feature modules](apps/desktop/src/renderer/features). The [platform API](apps/desktop/src/platform) handles native commands and events. The standalone MCP service shares the Rust file rules and checks folder and operation permissions, even when the desktop window is closed.

[Architecture](docs/architecture.md) · [Module guide](docs/architecture/desktop-modules.md) · [Regression and performance data](docs/development/0.14.0/REFACTOR.md)

| Directory | Contents |
| --- | --- |
| [apps/desktop](apps/desktop) | Desktop source, assets, lockfile, tests and Windows packaging scripts |
| [crates](crates) | Rust vault, search, statistics, sync and update services |
| [apps/mcp-server](apps/mcp-server) | Standalone Rust MCP binary |
| [packages/core](packages/core) | Shared recurrence rules and line comparison algorithms |
| [tools/windows](tools/windows) | Source archives and integrity checks |
| [docs](docs) | User guides and architecture in Chinese |

## Local build

**To run from source**, install Node.js 24, npm, Git, stable Rust and the Tauri prerequisites for the host OS. Windows builds need Visual Studio C++ tools, WebView2 and PowerShell 7 for packaging. For Linux dependencies see the [desktop workflow](.github/workflows/native.yml).

```sh
git clone https://github.com/flyingpig0812/DotMorn-One.git
cd DotMorn-One
npm run bootstrap
npm run dev
```

On Windows, `npm run package` creates an installer, ZIP and standalone EXE under `output/windows-*/assets/`.

After `npm run bootstrap`, run these commands from the repository root.

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | Check TypeScript types |
| `npm test` | Run automated tests, including temporary Git repositories |
| `npm run build` / `npm run test:native` | Build Tauri / test the Rust workspace |
| `npm run test:desktop` | Smoke-test WebView2 with a temporary vault after a Windows build |
| `npm run test:windows` | Run 25 WebView2 suites and two MCP checks on an interactive test desktop |
| `bash tools/linux/build-jammy.sh` | Build DEB and AppImage on a Linux x64 host using an Ubuntu 22.04 Docker container and check glibc compatibility. In a 22.04 build environment, use `npm run package:linux`. See the [build notes](.github/workflows/native.yml). |
| `python3 tools/linux/collect.py` | Set `BUNDLE_DIR` to the absolute path of this build’s `release/bundle` directory. Verify the architecture, package format and version, then stage files and checksums in `preview`. |
| `npm run package` | Package for the desktop host |
| `npm run release:inventory` | Inspect installed dependencies and license metadata |

## Contributing

<p>
  <a href="https://github.com/flyingpig0812/DotMorn-One/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/flyingpig0812/DotMorn-One?style=flat"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/flyingpig0812/DotMorn-One"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotMorn-One"></a>
</p>

[Report a bug](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=bug_report.md), [suggest a feature](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=feature_request.md) or [review pull requests](https://github.com/flyingpig0812/DotMorn-One/pulls). Include your OS version, steps to reproduce and a sanitized example. Read the [contribution guide](CONTRIBUTING.md) before submitting changes.

Please follow the [security policy](SECURITY.md) to report vulnerabilities privately. Keep real notes, credentials and complete configuration files out of public discussions.

Documentation improvements, examples and pull requests are welcome. If DotMorn One helps you, consider starring the project on GitHub.

## Credits and license

Thanks to [Tauri](https://tauri.app/), [Rust](https://www.rust-lang.org/), [React](https://react.dev/), [CodeMirror](https://codemirror.net/), [remark](https://remark.js.org/), [Lucide](https://lucide.dev/), [Playwright](https://playwright.dev/) and the wider open source community.

DotMorn One is available under the [MIT license](LICENSE). Include the copyright and permission notices in copies or substantial portions of the software. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency licenses and sources.
