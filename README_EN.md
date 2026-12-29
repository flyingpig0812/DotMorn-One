<h1 align="center">
  <img src="docs/assets/brand/banner-en.svg" width="100%" alt="DotMorn One · Turn knowledge into action, with AI by your side.">
</h1>

<p align="center">
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/flyingpig0812/DotMorn-One?color=6554d9"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/flyingpig0812/DotMorn-One/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="#download"><img alt="Windows and Linux x64" src="https://img.shields.io/badge/x64-Windows%20%2F%20Linux-4059a8"></a>
  <a href="#architecture"><img alt="Rust and Tauri 2" src="https://img.shields.io/badge/Rust-Tauri%202-363452"></a>
  <a href="#mcp"><img alt="MCP" src="https://img.shields.io/badge/MCP-30%20tools-0f8171"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/badge/license-MIT-25774a"></a>
</p>

<p align="center">
  <a href="README.md">简体中文</a> · <strong>English</strong>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><strong>Download for Windows or Linux</strong></a>
  &nbsp; · &nbsp; <a href="docs/user-guide.md">User guide (中文)</a>
  &nbsp; · &nbsp; <a href="CHANGELOG.md">Changelog</a>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/issues">Issues</a>
</p>

**Write a checkbox in a note. Check it off in your task list. The original Markdown changes.** Follow the task’s source link to get back to the query, decision, or conversation that prompted it.

DotMorn One is an open-source desktop app for Markdown notes and tasks. Pick a folder and start working offline, with no account. You can also give Codex, Claude Code, and other [MCP clients](#mcp) access to selected folders.

![A task is added to a release plan, found by searching for SQL, checked off, then opened at its original line.](docs/assets/demos/note-to-task.gif)

*In this Windows recording, an editor checks the SQL examples for a newsletter. The source link takes them back to line 16 of the release plan. The desktop UI shown here is in Chinese.*

## One checkbox, wherever you work

Keep action items next to the discussion in your meeting notes. Save the file and those items appear under **Tasks → Note tasks**. Tick a box there, then open the file in any text editor to see the result.

```diff
- - [ ] Check the SQL examples before publication
+ - [x] Check the SQL examples before publication
```

**Have a task without a note?** Open the Inbox, press `Ctrl+N`, type and hit Enter. Filter to standalone tasks when you want to work through your own list. Clearing completed Inbox items leaves the checkboxes in your meeting notes alone.

**Try it with sample data.** Create a sample vault from the welcome screen. Open *接口排查* (API troubleshooting), then check off *核对分页参数* (verify pagination parameters) under *任务清单 → 笔记待办*. Follow the filename back to the line. Return to Tasks to pick up where you left off, filters included.

## Plan your day without losing the deadline

The newsletter goes out Friday. You want to proofread it today. Add it to today’s plan and the deadline stays Friday. If publication moves, drag the task to its new date on the calendar.

![Creating a task, moving it across the board and rescheduling another task on the calendar.](docs/assets/demos/plan.gif)

| When you want to… | Try this |
| --- | --- |
| Capture an idea | Use the global quick-entry shortcut or Inbox. Add a reminder, a repeating schedule or one level of subtasks to a standalone task. |
| Move a project forward | Filter by project and priority. Switch to the board and group by status or project. Your filters carry over between views. |
| Review the week | Compare the last seven days with the previous seven. Explore streaks, completion trends and the yearly heatmap. Select a date to see what you finished. |

[See the statistics view](docs/assets/screenshots/task-statistics.png) · [How completion history works](docs/architecture/statistics.md)

<a id="mcp"></a>

## Give your AI client the source material

> List my overdue tasks and anything due today. Group them by project, read the source notes, and add one sentence of context and a filename for each task.

DotMorn One ships with a local MCP server and **30 tools**. Read-only access lets a client query tasks, search notes and follow links. You can grant specific write permissions later, such as creating a note, appending text or adding tasks.

Under **Settings → MCP & AI tools**, choose the folders to share, enable the service and apply your settings. Detect clients, review the proposed config changes and apply them in one step. Configuration helpers are available for **Codex, Claude Code, Cursor, VS Code, Claude Desktop and Gemini CLI**.

![Read-only permissions, client detection and the audit log for tasks_today and notes_read.](docs/assets/demos/mcp.gif)

*An isolated MCP test client requested due tasks and opened the source note about search performance. The log shows which tools ran, what they accessed and whether they succeeded.*

> **Sharing controls**　MCP is off by default and starts in read-only mode. An empty allowlist covers the whole vault. All clients share one policy, and a client may send retrieved content to its model provider. Clients can start the server after you quit the desktop app. To revoke access, disable the service and apply the change.

[Browse the tool list, client settings and recovery instructions](docs/mcp/README.md)

## Trace a query back to the design decision

Add `[[Index design]]` to a note on search performance. Open the graph and right-click a node to focus on nearby notes, from benchmarks to release plans. Click a node to open the file.

![Exploring the release plan and its neighbors, then opening a linked note from the graph.](docs/assets/demos/links.gif)

- **Organize a project.** Connect cards on a [canvas](docs/assets/screenshots/canvas.png). Add YAML properties to your notes and browse them as a [table or cards](docs/assets/screenshots/database.png) by project, status or owner.
- **Write technical docs.** Switch between live preview, source, split and reading views. Use tables, math, Mermaid diagrams, footnotes and embedded excerpts. [See a sample document](docs/examples/markdown-showcase.md).
- **Work with code and files.** Format JSON and SQL locally. Choose syntax highlighting for MySQL, SQL Server, PostgreSQL, SQLite, Oracle and more. Preview images, PDFs, Office documents and source files.
- **Set up your workspace.** Compare files in tabs, split panes or separate windows. Pick [light](docs/assets/screenshots/overview-light.png), [dark](docs/assets/screenshots/overview-dark.png) or [lavender](docs/assets/screenshots/overview-lavender.png), or follow the system. Tray and login startup are optional.

<details>
<summary>Watch a Markdown heading and highlighted query take shape, then switch SQL dialects</summary>

![Editing a fenced SQL block and selecting PostgreSQL in the dark theme.](docs/assets/demos/sql.gif)

</details>

## Your vault is a folder

Note tasks live in their source files. In a new vault, standalone tasks go into a separate Markdown inbox. Here’s an example with the default inbox path.

```text
MS工作室/
├── Release plan.md
├── Search performance.md
├── Index design.md
├── DotMorn One 任务/
│   └── 收件箱.md
└── Assets/
    └── Query plan.png
```

**Work locally.** Files appear as the folder is scanned. DotMorn One builds a SQLite FTS5 search index in the background. Use the status bar to check progress, pause or cancel. The rebuildable index contains a copy of your text. In-memory search is also available. [Index and privacy](docs/architecture/sqlite-index.md)

**Choose sync per vault.** Stay local, open a folder managed by another sync client, connect a NAS over WebDAV, use S3-compatible storage such as MinIO, or choose Git for diffs and history. [Sync and conflict handling](docs/sync-guide.md)

**Recover your work.** Restore earlier content from local history or recover a deleted file from the trash. Before the first sync, make a full backup outside the vault under **Settings → Local history and backups**.

## Display language

Windows and Linux include **English, 简体中文 and 繁體中文**. Press `Ctrl+,` and go to **Settings → Appearance → Display Language**. Choose a language to preview it, then select **Save Settings** or press `Esc` to cancel. You can switch offline without changing your notes, tasks or file names.

**[What’s new in v0.15.0](docs/releases/v0.15.0.md)** · Drop files into the attachment manager, preview Excel dates and merged cells, and import task CSVs with reordered columns.

## Download

**[Get the latest release](https://github.com/flyingpig0812/DotMorn-One/releases/latest)** · [All releases](https://github.com/flyingpig0812/DotMorn-One/releases) · [Changelog](CHANGELOG.md)

| Platform | Choose a package |
| --- | --- |
| Windows x64 | Use `Setup.exe` for a regular install, run the single EXE to try it out, or extract the entire ZIP and launch `DotMorn One.exe`. Requires WebView2. |
| Linux x64 | Install the DEB on a desktop compatible with Ubuntu 22.04 or later, or make the AppImage executable and run it. Global shortcuts on Wayland depend on portal support and permission. |

<details>
<summary>Existing vaults, migration and download verification</summary>

- For an existing Markdown or Obsidian vault, try a copy first. Check links, tasks and attachments. Plugins, layouts and advanced views may behave differently.
- On Electron v0.13.1 and earlier, quit the app and back up the entire vault before [migrating manually](docs/releases/v0.14.1.md). Users on v0.14.0 can update through v0.14.1.
- Check for updates under **Settings → About & Updates**. Linux users install or replace the verified file manually. Compare downloads against the release’s `SHA256SUMS.txt` with `Get-FileHash` or `sha256sum`. Ed25519 signatures authenticate update manifests. Windows executables do not carry an Authenticode signature.

</details>

## Architecture

**Rust and Tauri 2** handle desktop integration, file operations, indexing, sync and updates. DotMorn One uses WebView2 on Windows and WebKitGTK on Linux. For [v0.14.1](https://github.com/flyingpig0812/DotMorn-One/releases/tag/v0.14.1), the Windows x64 installer is about **8.6 MB** and the standalone EXE is about **27 MB**.

The [React and TypeScript frontend](apps/desktop/src/renderer) uses CodeMirror 6 for Markdown editing. The [desktop host](apps/desktop/src-tauri) and [standalone MCP server](apps/mcp-server) share the Rust core’s vault access rules. MCP clients launch the server locally over stdio, with no separate host to provision.

[Architecture overview](docs/architecture.md) · [Desktop modules](docs/architecture/desktop-modules.md) · [Background jobs](docs/architecture/background-tasks.md) · [Update protocol](docs/architecture/updates.md)

## Build from source

Install Git, Node.js 24, npm, stable Rust and the Tauri prerequisites for your OS. Windows builds require the Visual Studio C++ toolchain and WebView2, with PowerShell 7 for packaging. See the [desktop workflow](.github/workflows/release.yml) for Linux dependencies.

```sh
git clone https://github.com/flyingpig0812/DotMorn-One.git
cd DotMorn-One
npm run bootstrap
npm run dev
```

From the repository root, run `npm run typecheck`, `npm test` and `npm run test:native` to check the frontend and Rust workspace. Use `npm run package` to package for the current desktop OS. Local builds omit the official update verification key by default. Download updates manually from the release page.

## Contributing

See the [translation guide](docs/development/internationalization.md) for language files and checks.

<p>
  <a href="https://github.com/flyingpig0812/DotMorn-One"><img alt="Stars" src="https://img.shields.io/github/stars/flyingpig0812/DotMorn-One"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/flyingpig0812/DotMorn-One/total"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotMorn-One"></a>
</p>

[Report a bug](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=bug_report.md) · [Request a feature](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=feature_request.md) · [Contribute](CONTRIBUTING.md) · [Report a vulnerability privately](SECURITY.md)

Licensed under [MIT](LICENSE). Please use sample data in bug reports and screenshots. See [third-party notices](THIRD_PARTY_NOTICES.md) for component licenses.
