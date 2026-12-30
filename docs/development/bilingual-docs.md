# 双语文档维护 / Bilingual documentation

[简体中文](#简体中文) · [English](#english)

## 简体中文

### 选对文件

| 内容 | 简体中文 | English |
| --- | --- | --- |
| 首页 | [README](../../README.md) | [README_EN](../../README_EN.md) |
| 更新记录 | [CHANGELOG](../../CHANGELOG.md) | [CHANGELOG_EN](../../CHANGELOG_EN.md) |
| 截图 | [zh-CN](../assets/screenshots/zh-CN) | [en-US](../assets/screenshots/en-US) |
| 演示 | [zh-CN](../assets/demos/zh-CN) | [en-US](../assets/demos/en-US) |

每个版本只有一份说明，先写简体中文，再写英文。GitHub Release 和桌面更新清单读取同一份文件。更新本地历史文档不会自动修改已发布的 GitHub 页面或签名清单。新旧截图分目录保存，旧路径留给已有链接。

### 录制真实客户端

1. 在 Windows 安装项目的构建依赖、WebView2、FFmpeg 和 FFprobe，运行 `npm run bootstrap`，按[本地构建说明](../../README.md#本地构建)生成当前代码的 `target/release/dotmorn-one.exe`。录制命令复用该程序，开始前请确认它已包含最新界面。
2. 在仓库根目录运行 `npm run docs:capture`。脚本通过 WebView2 录制中英文界面，给每个场景创建独立的临时库、应用配置和客户端配置。示例文件来自 [fixtures.mjs](../../apps/desktop/scripts/docs/fixtures.mjs)。MCP 只验证临时库的查询权限，无需配置个人 AI 客户端。
3. 检查 `.verify/docs-media/{zh-CN,en-US}` 下的 PNG 和演示帧，确认两种语言的菜单、正文、任务、示例库名与图注一致。不要发布个人路径、凭据或实际笔记。需要补录时，例如运行 `node apps/desktop/scripts/docs/record.mjs en-US planning`。可用场景见 [scenes.mjs](../../apps/desktop/scripts/docs/scenes.mjs)。
4. 执行 `npm run docs:media`。脚本将五组桌面操作及侧栏、外观演示编码成 GIF，逐个解码核验，再复制两套图片到上表目录。添加或删除场景时同步修改[素材清单](../../tools/docs/media.mjs)和两份 README。每张 PNG 上限为 1 MiB，每个 GIF 上限为 2 MiB。

### 准备版本说明

1. 从[双语模板](../releases/template.md)复制到 `docs/releases/vX.Y.Z.md`，替换版本号。在「新功能、优化、修复」下逐项写明行为变化和适用平台。中英文项目一一对应。没有内容的分类可用一条说明，避免虚构更新。
2. 同步两份更新记录和[待发布摘要](../releases/unreleased.md)。草稿标题保留「未发布 / Unreleased」，不要把草稿下载地址写成可用的发行包。
3. 发版前核对实际包名，按[既有说明](../releases/v0.15.0.md)补齐两种语言的 Windows、Linux、源码及校验文件链接。移除本次版本说明及两份更新记录中的草稿标记，并更新首页的正式版和预览提示。
4. 运行下方检查。正式版检查要求版本号与桌面包一致，拒绝未完成的草稿。版本说明去除首尾空白后不得超过 48,000 个 UTF-16 代码单元。发布前还应检查下载目标和 GitHub 渲染效果。不要手工编辑已签名清单。

## English

### Capture the desktop UI

Both READMEs use the same scenes with localized content, filenames and alt text. Keep previous assets available for existing links. The [inventory](../../tools/docs/media.mjs) defines the image names and GIF frame counts.

1. On Windows, install the project prerequisites, WebView2, FFmpeg and FFprobe. Run `npm run bootstrap` and prepare a current release build at `target/release/dotmorn-one.exe`. The recorder reuses this executable.
2. From the repository root, run `npm run docs:capture`. Each scene runs with an isolated WebView2 profile, demo vault and client settings. The local MCP check uses read-only access to [fictional notes](../../apps/desktop/scripts/docs/fixtures.mjs).
3. Review the PNGs in `.verify/docs-media/{zh-CN,en-US}`. Check the UI and example data for untranslated text, personal paths and secrets. To repeat one scene, run `node apps/desktop/scripts/docs/record.mjs en-US planning`. See [available scenes](../../apps/desktop/scripts/docs/scenes.mjs).
4. Run `npm run docs:media` to encode, decode and verify the GIFs and copy both sets into the documentation. Update both READMEs and the inventory when changing the set. Keep each PNG under 1 MiB and each GIF under 2 MiB.

### Write a release

1. Copy the [template](../releases/template.md) to `docs/releases/vX.Y.Z.md`. Replace the version. Write Simplified Chinese first, followed by English. Keep New Features, Improvements and Bug Fixes in that order with matching entries. State when a category has no changes.
2. Update both changelogs and the [unreleased summary](../releases/unreleased.md). Keep the draft marker until the release is ready.
3. Before tagging, check package names against the build and add the same Windows, Linux, source and checksum links to both sections. Follow the [published version example](../releases/v0.15.0.md#english). Remove the selected version’s draft markers and update the stable and preview references in both READMEs.
4. Run the checks below. Verify downloads and GitHub rendering separately. GitHub Releases and the desktop update manifest consume the same file. Keep trimmed notes within 48,000 UTF-16 code units. Local documentation changes leave existing GitHub releases and signed manifests intact.

### 本地检查 / Local checks

```sh
npm run docs:check
npm run docs:test
node tools/check-docs.mjs --release 0.15.0
```

最后一条命令中的版本号应与桌面包一致。Use the actual desktop package version for the last command. Checks run locally with Node.js 24 and do not upload files or sign releases.
