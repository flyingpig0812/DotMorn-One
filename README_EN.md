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
  &nbsp; · &nbsp; <a href="https://dot.msstd.com/"><strong>Product website</strong></a>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/releases/latest"><strong>Download for Windows or Linux</strong></a>
  &nbsp; · &nbsp; <a href="docs/user-guide.md">User guide (Chinese)</a>
  &nbsp; · &nbsp; <a href="CHANGELOG_EN.md">Changelog</a>
  &nbsp; · &nbsp; <a href="https://github.com/flyingpig0812/DotMorn-One/issues">Issues</a>
</p>

**Write a task in a note. Check it off in Tasks. See the change in the original Markdown.** DotMorn One brings a Markdown editor, a task list and a knowledge graph into one desktop workspace. Choose a local folder and start working offline. No account required. Optionally let Codex, Claude Code or other [MCP clients](#mcp) search folders you choose.

![Adding a task to Release plan, searching for SQL in Tasks, checking it off and reopening the source note](docs/assets/demos/en-US/note-to-task.gif)

*Recorded with the Windows development build in the MS Studio demo vault. An editor adds a SQL review to the newsletter plan. Completing it in Tasks checks the box in the original note.*

[Full workspace](docs/assets/screenshots/en-US/overview-lavender.png) · [Planning](#plan-your-day-without-losing-the-deadline) · [AI tools](#mcp) · [Stable release](docs/releases/v0.15.6.md#english)

## One checkbox, one source

Write an action item next to the discussion in your meeting notes. Save the file, open **Tasks → Note tasks** and search for `SQL`. Check off the result and follow its filename back to the conversation. Open the same file in any text editor to see the change.

```diff
- - [ ] Verify the SQL example
+ - [x] Verify the SQL example
```

**Have a task without a note?** In **Tasks → Inbox**, press `Ctrl+N`, type a task and press Enter. Turn on **Standalone tasks only** to focus on the list. Clearing completed Inbox tasks leaves checkboxes in your notes alone.

## Plan your day without losing the deadline

The newsletter goes out Friday. You want to proofread it today. Choose **Plan for Today** and the deadline stays Friday. If publication moves, drag the task to a new date on the calendar.

![Creating Publish this issue, completing it on the board and moving another task to a new date on the calendar](docs/assets/demos/en-US/plan.gif)

| Goal | How to do it |
| --- | --- |
| Capture an idea | Use Quick Entry or Inbox. Open the [task list](docs/assets/screenshots/en-US/task-list.png) to set reminders, a repeating schedule and one level of subtasks on standalone tasks. |
| Move a project forward | Filter by project or priority, then group the [board](docs/assets/screenshots/en-US/task-board.png) by status or project. Filters carry over between views. |
| Reschedule work | Check what’s due each day on the [calendar](docs/assets/screenshots/en-US/task-calendar.png) and drag tasks to new dates. |
| Review the week | Compare the last seven days with the previous seven in [Statistics](docs/assets/screenshots/en-US/task-statistics.png). Explore streaks, trends and the annual heatmap. Select a date to see individual completions. [How statistics work](docs/architecture/statistics.md) |

<a id="mcp"></a>

## Give your AI client the source material

> List my overdue tasks and anything due today. Group them by project, read the source notes, and add one sentence of context and a filename for each task.

DotMorn One ships with a local MCP server and **30 tools**. Read-only access lets a client query tasks, search notes and follow links. You can grant specific write permissions later, such as creating a note, appending text or adding tasks.

Under **Settings → MCP & AI Tools**, choose the folders to share, enable the service and apply your settings. Detect clients, review the proposed config changes and apply them in one step. The eight supported clients are **Codex, Claude Code, Cursor, VS Code, Claude Desktop, Gemini CLI, Qoder CN desktop and Qoder CN IDE**.

Select clients with the checkboxes for batch setup. The connection indicator reflects live sessions. Expand **Other AI tools** to check for 23 additional tools, including TRAE, CodeBuddy, Qwen Code and Windsurf. These checks are read-only.

![Read-only permissions, client detection and the audit log for tasks_today and notes_read.](docs/assets/demos/en-US/mcp.gif)

[Permissions](docs/assets/screenshots/en-US/mcp-permissions.png) · [Clients](docs/assets/screenshots/en-US/mcp-clients.png) · [Activity Log](docs/assets/screenshots/en-US/mcp-audit.png)

*An isolated MCP test client requested due tasks and opened the *Search design* source note. The log shows which tools ran, what they accessed and whether they succeeded.*

> **Sharing controls**　MCP is off by default and starts in read-only mode. An empty allowlist covers the whole vault. All clients share one policy, and a client may send retrieved content to its model provider. Clients can start the server after you quit the desktop app. To revoke access, disable the service and apply the change.

[Browse the tool list, client settings and recovery instructions](docs/mcp/README.md)

## Trace a query back to the design decision

Add `[[Index design]]` to the *Search design* note. Open the graph and right-click a node to focus on nearby notes, from benchmarks to release plans. Click a node to open the file.

![Exploring the release plan and its neighbors, then opening a linked note from the graph.](docs/assets/demos/en-US/links.gif)

[Graph View](docs/assets/screenshots/en-US/knowledge-graph.png) · [Markdown editor](docs/assets/screenshots/en-US/markdown-editor.png) · [SQL highlighting](docs/assets/screenshots/en-US/code-editor.png) · [Attachments](docs/assets/screenshots/en-US/attachments.png)

- **Organize a project.** Connect cards on a [canvas](docs/assets/screenshots/en-US/canvas.png). Add YAML properties to your notes and browse them as a [table or cards](docs/assets/screenshots/en-US/database.png) by project, status or owner.
- **Write technical docs.** Switch between live preview, source, split and reading views. Use tables, math, Mermaid diagrams, footnotes and embedded excerpts. [See a sample document](docs/examples/markdown-showcase.md).
- **Work with code and files.** Format JSON and SQL locally. Choose syntax highlighting for MySQL, SQL Server, PostgreSQL, SQLite, Oracle and more. Preview images, PDFs, Office documents and source files.
- **Compare sources.** Work in tabs, split panes or separate windows. Enable the system tray and startup at login as needed.

<details>
<summary>Watch a Markdown heading and highlighted query take shape, then switch SQL dialects</summary>

![Editing a fenced SQL block and selecting PostgreSQL in the dark theme.](docs/assets/demos/en-US/sql.gif)

</details>

## Keep each chart beside the text it explains

In these meeting notes, the attendance chart sits beside the visitor plan and the seating table stays with the opening hours. The **[v0.15.6 release](docs/releases/v0.15.6.md#english)** uses the structure of nested lists to match local images with nearby text. In a narrow pane, each image moves below its text.

In meeting notes, escaped times and time zones read as `14:29 - 15:14 (GMT+08)`. Adjacent mentions such as `@Sam@Alex` appear as separate name badges. Switch to Source view to see the original escapes and names.

![Spring book fair notes with an attendance chart and seating table beside their respective lists](docs/assets/screenshots/en-US/image-layout.png)

Choose defaults in **Settings → Markdown → Images and layout** or hover over an image in Live Preview and select **⋯** to adjust just that image. Opening a note leaves the file untouched. To keep the list structure in other Markdown editors, review the indentation changes under **More note actions → Preview layout fixes** before applying them.

## Your vault is a folder

Note tasks live in their source files. In a new vault, standalone tasks go into a separate Markdown inbox. Here are some files in the demo vault.

```text
MS Studio/
├── Release plan.md
├── Search design.md
├── Index design.md
└── Assets/
    └── Stories.csv
```

**Work locally.** Files appear as the folder is scanned. DotMorn One builds a SQLite FTS5 search index in the background. Use the status bar to check progress, pause or cancel. The rebuildable index contains a copy of your text. In-memory search is also available. [Index and privacy](docs/architecture/sqlite-index.md)

**[Choose sync per vault](docs/assets/screenshots/en-US/sync-settings.png)** Stay local, open a folder managed by another sync client, connect a NAS over WebDAV, use S3-compatible storage such as MinIO, or choose Git for diffs and history. [Sync and conflict handling](docs/sync-guide.md)

**Recover your work.** Restore earlier content from local history or recover a deleted file from the trash. Before the first sync, make a full backup outside the vault under **Settings → Local History & Backup**.

## Language and workspace

![MS Studio in Lavender with a note list, the newsletter plan, a checklist and an outline](docs/assets/screenshots/en-US/overview-lavender.png)

Press `Ctrl+,` and open **Settings → Appearance → Display Language**. Choose English, Simplified Chinese, Traditional Chinese or the system language. Preview the result immediately, then select **Save Settings** or press `Esc` to cancel. Both Windows and Linux can switch offline. Your notes, tasks and filenames keep their original text.

[Appearance](docs/assets/screenshots/en-US/appearance-settings.png) · [Light](docs/assets/screenshots/en-US/overview-light.png) · [Dark](docs/assets/screenshots/en-US/overview-dark.png) · [Lavender](docs/assets/screenshots/en-US/overview-lavender.png) · [Language and theme demo](docs/assets/demos/en-US/appearance.gif)

### Customize the Notes sidebar (development preview)

New Note, Daily Note, Graph View and Attachments are pinned by default. Open [More Tools](docs/assets/screenshots/en-US/more-tools.png) and use the pin next to a tool to add it. Drag to reorder or right-click to unpin. Preview and save a layout under [Toolbar & Sidebar](docs/assets/screenshots/en-US/sidebar-settings.png).

<details>
<summary>Watch how to pin Properties, rearrange shortcuts and collapse the sidebar</summary>

![Pinning Properties from More Tools, reordering shortcuts and collapsing to icons](docs/assets/demos/en-US/sidebar.gif)

</details>

## Download

**[Get the latest release](https://github.com/flyingpig0812/DotMorn-One/releases/latest)** · [All releases](https://github.com/flyingpig0812/DotMorn-One/releases) · [Changelog](CHANGELOG_EN.md)

| Platform | Choose a package |
| --- | --- |
| Windows x64 | Use `Setup.exe` for a regular install, run the single EXE to try it out, or extract the entire ZIP and launch `DotMorn One.exe`. Requires WebView2. |
| Linux x64 | Install the DEB on a desktop compatible with Ubuntu 22.04 or later, or make the AppImage executable and run it. Global shortcuts on Wayland depend on portal support and permission. |

<details>
<summary>Existing vaults, migration and download verification</summary>

- For an existing Markdown or Obsidian vault, try a copy first. Check links, tasks and attachments. Plugins, layouts and advanced views may behave differently.
- On Electron v0.13.1 and earlier, quit the app and back up the entire vault before [migrating manually](docs/releases/v0.14.1.md#english). Users on v0.14.0 can update through v0.14.1.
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

See the [translation guide](docs/development/internationalization.md) for language files and checks. For screenshots and release notes, use the [bilingual documentation guide](docs/development/bilingual-docs.md#english).

<p>
  <a href="https://github.com/flyingpig0812/DotMorn-One"><img alt="Stars" src="https://img.shields.io/github/stars/flyingpig0812/DotMorn-One"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/releases"><img alt="Downloads" src="https://img.shields.io/github/downloads/flyingpig0812/DotMorn-One/total"></a>
  <a href="https://github.com/flyingpig0812/DotMorn-One/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/flyingpig0812/DotMorn-One"></a>
</p>

[Report a bug](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=bug_report.md) · [Request a feature](https://github.com/flyingpig0812/DotMorn-One/issues/new?template=feature_request.md) · [Contribute](CONTRIBUTING.md) · [Report a vulnerability privately](SECURITY.md)

Licensed under [MIT](LICENSE). Please use sample data in bug reports and screenshots. See [third-party notices](THIRD_PARTY_NOTICES.md) for component licenses.
