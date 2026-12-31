# Changelog

[简体中文](CHANGELOG.md) · **English** · [Back to the README](README_EN.md)

## 0.15.6 · Meeting notes, tables, and code copying

[Release notes and downloads](docs/releases/v0.15.6.md#english)

### ✨ New Features

- Live Preview and Reading view can show adjacent `@mentions` as separate name badges. In **Settings → Markdown**, turn off badges or just hide the initials. Initials come from the note and are generated offline.
- Live Preview now supports inline math, reference links, and linked images. Indented code blocks also have a copy button.

### ⚡ Improvements

- Meeting notes use a continuous rule for each quotation. Paragraphs and nested quotes keep their structure, and empty quote lines take less space. The active line still shows its Markdown while you edit.
- Table cells follow the same inline formatting rules as prose. Preview tables inside lists and quotes, including rows with missing trailing cells. Click these tables to edit their source.
- Removed the permanent tab list and new tab buttons to leave more room for file names.

### 🐛 Bug Fixes

- Fixed line numbers drifting out of alignment when images loaded in a short note after a tab switch or a display scaling change.
- Fixed visible escape characters in times and time zones. Comparisons, numeric ranges, and escaped punctuation are less likely to trigger formatting.
- Fixed cases where `%%` inside code hid text, copied code included quote or list prefixes, or a copy button remained visible inside a multiline comment.
- Fixed underscores in field names, pipes in code that split cells, and inconsistent rendering of links, entities, and line breaks in tables.

## 0.15.5 · Image layout compatibility

[Release notes and downloads](docs/releases/v0.15.5.md#english)

### ✨ New Features

- In Live Preview you can explicitly right-align a standalone image without setting a width. The choice persists when you reopen the note.

### ⚡ Improvements

- Automatic layout places legacy right-aligned images alongside nested lists when space permits and below the text in narrow panes. Explicit pixel and percentage widths and ordinary standalone images retain their settings.

### 🐛 Bug Fixes

- Fixed a legacy zero-width alignment marker that left a blank area beside the first image while subsequent figures appeared next to their lists.
- Aligned the top of each figure with its first list item in Reading mode.
- Fixed an out-of-range line number that could prevent notes with mixed LF and CRLF line endings from opening.

## 0.15.4 ·  Markdown images and nested lists

[Release notes](docs/releases/v0.15.4.md#english)

### ✨ New Features

- Open **Settings → Markdown → Images and layout** to choose the default width, placement, column ratio, captions, list markers and paragraph spacing. These settings affect the display only.
- In Live Preview, hover over an image and select **⋯** to set a width in pixels or percent, edit the caption, align the image on its own line or place it beside text. Click the image for a closer look.
- Choose **More note actions → Preview layout fixes** to review proposed indentation changes line by line. Applying them follows your normal save settings. Press `Ctrl+Z` once to undo the entire repair.

### ⚡ Improvements

- Local images can sit beside the nested lists they illustrate. By default, narrow panes stack the image below the text and panoramic images get a separate row. Images retain their aspect ratio.
- Regular images default to a maximum width of 640 px. Explicit widths take precedence, including width and alignment comments from earlier versions.
- Nested lists use discs, circles and squares. Wrapped lines align with the text. Choose compact, standard or relaxed spacing between paragraphs.

### 🐛 Bug Fixes

- Fixed exported Markdown where a detached image could split a nested list, turn later items into indented code and expose bold markers. Fenced code and ambiguous indentation are left alone.
- Live Preview, split preview and Reading now recognize the same list patterns with LF and CRLF line endings. Fixed misaligned line numbers when images load in short notes.

## 0.15.3 · AI client detection and software updates

[Release notes and downloads](docs/releases/v0.15.3.md#english) · [MCP guide (Chinese)](docs/mcp/README.md)

### ✨ New Features

- Set up **Qoder CN desktop and Qoder CN IDE** independently. Each edition has its own MCP configuration file, so you can preview, apply, remove or restore entries separately.
- Expand **Other AI tools** under **Settings → MCP & AI Tools → Clients** to search **23 additional tools**, including TRAE, CodeBuddy, Qwen Code and Windsurf. This read-only list distinguishes signs of an installation, a local profile and no match.

### ⚡ Improvements

- The Clients page now detects clients automatically and lists local matches first. Use checkboxes for batch setup. The service card shows authorized tools and active sessions separately.
- Stable builds now fetch the signed update manifest from the latest GitHub release first, reducing calls to the Releases API. The preview channel continues to use the release list.
- The updater shows the last attempt and the last successful check separately. When GitHub limits requests, it displays the retry time and postpones automatic checks while keeping your proxy settings.

### 🐛 Bug Fixes

- The batch selection control no longer looks like an off switch after Codex setup. You can see whether a client is configured, disabled, needs migration or has a live connection. Service tests no longer count as client sessions.
- Fixed missed detections for Qoder CN installations that use the launcher. A shared folder alone no longer marks both editions as installed.
- Fixed an issue that reported GitHub access denials as rate limits. If manifest signature verification fails, the update stops and the last successful check time stays unchanged.

## 0.15.2 · Codex configuration migration and MCP compatibility fixes

[Release notes and downloads](docs/releases/v0.15.2.md#english) · [MCP guide (Chinese)](docs/mcp/README.md)

### ✨ New Features

- Open **Settings → MCP & AI Tools → Clients** and select **Migrate** to preview the updated Codex service path. On confirmation, DotMorn One creates an encrypted local backup before updating the path and, when needed, the server name.

### ⚡ Improvements

- Migration keeps the enabled state, timeouts, comments and other MCP servers intact. Disabled entries have a separate status. Use **Repair Service** if the service component is missing.

### 🐛 Bug Fixes

- Fixed false name conflicts when a Codex entry includes `enabled` or other client options.
- Fixed the upgrade path for Codex entries that still point to the old DotTask MCP executable. Unrecognized paths, unexpected arguments and duplicate old and new entries still block changes.

## 0.15.1 · Customize the Notes sidebar and see task priorities in your language

[Release notes and downloads](docs/releases/v0.15.1.md#english)

### ✨ New Features

- Open **More Tools** in Notes and hover over a tool to pin it. Drag pinned tools to reorder them, or right-click to move or unpin one.
- The arrow next to **New Note** also creates canvases and databases. In the collapsed sidebar, right-click the icon or focus it and press the Down arrow.
- Preview your shortcuts and their order in **Settings → Toolbar & Sidebar**. Save to keep the layout or cancel to restore it. Changes made directly in the sidebar are saved on this device immediately.

### ⚡ Improvements

- New Note, Daily Note, Graph View and Attachments are pinned by default. More Tools groups the remaining actions by purpose and omits shortcuts you have already pinned. It stays available even if you unpin everything.
- Navigate menus with the arrow keys, Home, End and Esc. Press Shift+F10 for the context menu. Changing the display language preserves the order of your shortcuts.
- Search the editor’s slash menu in the display language or in Simplified Chinese. Switching languages preserves your shortcuts and note content.
- Both READMEs have screenshots and demos in their own language. Release notes and changelogs are available in English and Simplified Chinese.

### 🐛 Bug Fixes

- Task board cards now show priorities in English or Traditional Chinese when you select those languages. Cards, filters and bulk editing use consistent labels. Stored priorities are unchanged.
- Added missing English and Traditional Chinese translations for editor context menus, table actions, image previews, note links and footnotes.
- Fixed untranslated boolean labels, groups and summaries in database views, along with prompts for backups, sync and file associations. Your field names and content remain as written.
- Resetting the sidebar preserves custom editor toolbar settings. Tools hidden in older preferences stay unpinned after an upgrade.

## 0.15.0 · English, Traditional Chinese and attachment improvements

[Release notes and downloads](docs/releases/v0.15.0.md#english)

### ✨ New Features

- On Windows and Linux, press `Ctrl+,` and open **Settings → Appearance → Display Language**. Preview English, Traditional Chinese, Simplified Chinese or the system language. Select **Save Settings** to keep the change or press `Esc` to cancel.
- Drop one or more files directly into **Attachments**. The same checks apply as when you choose **Add Attachment**. A folder or unsupported file pauses the whole batch and shows what needs attention.

### ⚡ Improvements

- **Attachments** · Expand filters in small windows. References show the line number in a note or the card ID on a canvas.
- **Task import** · CSV columns can appear in any order. The importer recognizes English, Traditional Chinese and Simplified Chinese headers and lists all rows and fields that need attention before import.

### 🐛 Bug Fixes

- **Attachment filters** · Dropdowns stay visible, drag hints disappear on cancellation and a new check clears the previous error.
- **Attachment links** · Links copied from the viewer now resolve correctly when pasted into notes in subfolders.
- **Markdown references** · File moves and broken-link checks now account for reference-style links. A shared definition is updated once, preserving titles, fragments and query parameters.
- **Excel previews** · Dates and times display correctly. Merged headings remain visible across page breaks and after filtering.
- **Search** · Sorting by folder now gives the expected order. Folder filters normalize slashes, case and full-width characters across notes, canvases, databases and attachments, including saved searches.
- **Tasks** · New tasks use the selected calendar date after a month change. Plain-text imports accept tasks that start with a tag such as `[Urgent]`.

## 0.14.3 · Opening Default Apps on Windows

[Release notes and downloads](docs/releases/v0.14.3.md#english)

### ⚡ Improvements

- If Windows declines a request to open the DotMorn One settings page, the app tries the Default Apps list and gives manual instructions if both routes fail.

### 🐛 Bug Fixes

- **Settings → Files & Data → File Associations** now opens Windows Settings reliably. On a registered installation, the buttons for `.md`, `.canvas` and `.base` request the DotMorn One page. The button below them opens all default apps. Previously these actions could open the Documents folder.
- Returning quickly from Windows Settings now refreshes the displayed default application.

## 0.14.2 · File associations and desktop integration

[Release notes and downloads](docs/releases/v0.14.2.md#english)

### ✨ New Features

- Check and choose a separate default app for Markdown notes (`.md`), canvases (`.canvas`) and databases (`.base`) in **Settings → Files & Data → File Associations**.
- Each file type has an icon. The Windows installer adds DotMorn One to **Open with**. Standalone EXE and ZIP users can register, repair or remove that entry manually.
- The Linux DEB includes desktop associations. The AppImage supports per-user registration and removal. Confirm each default separately.

### ⚡ Improvements

- Returning from system settings refreshes registration and default status separately. After moving a portable copy, you can repair its entry without disturbing another installation.
- Opening a file outside the vault shows which folder would be opened and indexed. Cancelling keeps your current workspace.
- The settings page adapts to light, dark, lavender and system themes, with controls that fit smaller windows.

### 🐛 Bug Fixes

- Opening several files now continues past moved, deleted or inaccessible items.

## 0.14.1 · Unified updates for Windows and Linux

[Release notes and downloads](docs/releases/v0.14.1.md#english) · [Update protocol](docs/architecture/updates.md)

- A shared signed manifest verifies the operating system, architecture, installation type, minimum supported version, file size and SHA-256.
- Failed updates offer a link to the official release page. Only this release also includes the two transitional manifests understood by v0.14.0.
- Public releases start at v0.14.0. Back up earlier vaults before migrating manually. See the [Electron archive](docs/archive/electron/README.md).

## 0.14.0 · Windows and Linux desktops with Tauri 2 and Rust

[Release notes and downloads](docs/releases/v0.14.0.md#english) · [Desktop modules](docs/architecture/desktop-modules.md)

### Before upgrading

The desktop app uses a new profile. Save and quit the previous app, back up your vault and attachments, download manually and check a copy first. Preferences, history, credentials, startup items and MCP grants require separate setup. Verify notes, tasks and attachments before enabling sync. Avoid concurrent writes by both versions.

### Desktop and workspace

- Tauri 2 replaces Electron. Windows uses WebView2 and ships as Setup, standalone EXE and ZIP. Linux uses WebKitGTK and adds DEB and AppImage.
- File trees load in batches. You can edit, save, pause and resume during indexing. The app creates and upgrades SQLite FTS5 automatically and also supports in-memory search.
- Split and main editors share save coordination. Document identity, text composition and external revision checks protect edits during search navigation, vault changes and autosave.
- Windows supports login startup, tray controls and reminders. Linux handles X11 and Wayland shortcut registration and changes to portal permissions.

### Architecture and maintenance

- The React 19, TypeScript and CodeMirror 6 workspace separates features and coordinates documents, navigation and sessions. Controls, date and size formatting, downloads and errors share utilities.
- Rust modules separate files, search, storage, sync and updates. Task parsing and rewriting, sync planning and execution, and desktop windows and tray actions have separate responsibilities. The MCP process shares file and vault access rules with the desktop.
- Node reference code moved to tests. Dependency and cycle checks cover module boundaries. Regression tests cover settings sections, canvas error handling and saving tasks.
- Both platforms verify their own Ed25519-signed manifests and SHA-256 checksums in this version. See the [historical performance measurements](docs/development/0.14.0/REFACTOR.md).
