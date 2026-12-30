# DotMorn One MCP · 桌面端

原生预览版在 Windows、Linux、macOS 共用独立 Rust 标准输入输出服务，随主程序分发，启用后写入本版本配置目录的 `MCP` 子目录。客户端由用户选择配置位置，手机端不启动本地 MCP。下表中的 Windows 文件位置仅适用于 Windows。macOS 的配置与启动仍需原生环境复验。

把本机笔记库连接到 AI 客户端。DotMorn One 默认关闭 MCP，首次启用为只读。客户端可以向模型服务发送检索到的笔记和任务。请先用测试库确认授权范围。

Codex 使用 `dotmorn-one` 和 `DotMornOne.Mcp.exe`。升级后若检测到指向旧版 DotTask 的配置，可在「客户端」点击「一键迁移」，核对目标路径后确认。迁移会加密备份配置，保留 `enabled`、超时参数、注释和其他服务。重新加载 Codex 后生效。若同时存在新旧节点、程序路径不明或启动参数不匹配，应用会停止写入。

## 首次使用

1. 打开目标笔记库，进入 **设置 → MCP 与 AI 工具**，勾选「启用服务」。
2. 在「访问权限」选择只读、日常助手或自定义。按行输入库内相对目录，用 / 分隔，例如 `工程/公开`。允许列表留空表示全库，排除优先。建议先设置允许目录。需要独立任务时纳入 `DotMorn One 任务`（旧库可能为 `MyNode 任务`），日记需要 `Daily`。
3. 点击「应用 MCP 设置」并测试服务。该按钮立即保存，退出普通设置时点取消也会保留已应用的 MCP 修改。
4. 在「客户端」点击「检测客户端」，选择一键配置或勾选多个客户端。核对文件路径、变更类型和新增片段，确认后写入。各客户端独立处理，失败项不会覆盖其他项。需要手动配置时，展开对应行复制片段，按客户端格式合并。
5. 重载或重启客户端，按客户端要求确认是否信任该服务。尝试询问「用 dotmorn-one 查看今天到期的任务」。在「调用记录」核对结果。配置成功和实际连接分别显示。客户端可能仅在发起请求时建立短连接。

## 用示例库核对授权

先以只读模式要求客户端「列出今天到期的任务，并附上来源笔记」。在「调用记录」按工具名 `tasks_today` 筛选，核对时间和结果。客户端可能选择其他查询工具，必要时清除筛选查看全部调用。

![示例库只读权限](../assets/screenshots/mcp-settings.png)

![示例库的只读调用记录](../assets/screenshots/mcp-audit.png)

**退出桌面应用不会撤销授权。** 客户端可以按需启动独立的本地服务。要阻止后续调用，取消勾选「启用服务」，点击「应用 MCP 设置」。移除某个客户端的配置和禁用整个服务是两个独立操作。

## 客户端配置

![隔离环境中可配置的六种客户端](../assets/screenshots/mcp-clients.png)


| 客户端 | 默认位置 | 节点 |
| --- | --- | --- |
| Codex | `~/.codex/config.toml`，支持 CODEX_HOME | `[mcp_servers.dotmorn-one]` |
| Claude Code | `~/.claude.json` | `mcpServers.dotmorn-one` |
| Cursor | `~/.cursor/mcp.json` | `mcpServers.dotmorn-one` |
| VS Code | `%APPDATA%/Code/User/mcp.json` | `servers.dotmorn-one` |
| Claude Desktop | `%APPDATA%/Claude/claude_desktop_config.json` | `mcpServers.dotmorn-one` |
| Gemini CLI | `~/.gemini/settings.json` | `mcpServers.dotmorn-one` |

检测依据为默认配置文件、目录和常用程序路径。非默认配置、远程环境、WSL、商店版或组织管理安装需自行核对。原生版显式指定 `DOTMORN_PROFILE` 的隔离实例和 Electron 版显式传入 `--user-data-dir` 的隔离实例只操作该目录里的 test-home 与 test-appdata。客户端重载、信任审批和企业策略仍由客户端控制。

仅合并 dotmorn-one 节点。同名内容不匹配、配置异常或预览过期时停止。每个客户端仅保留上一次变更前的加密快照，原生版使用 Windows DPAPI、macOS 钥匙串或 Linux Secret Service 保护。Electron 回退版使用 safeStorage。恢复前会检查原文件是否又被修改。若文件在上一次配置前不存在，确认恢复会移除新建且未再改动的文件。移除配置仅处理匹配的节点。请勿在客户端正修改配置时同时操作。

## 权限与数据

- 只读开放笔记、目录、链接、任务与项目查询。日常助手可新建、追加、创建文件夹、管理任务和项目，不允许覆盖正文、移动和删除。追加内容可能包含 Markdown 待办。细粒度控制按工具生效，已授权读取的 Markdown 正文包含其中的待办。
- 仅授权一个库，切换工作区不会自动授权新库。需要时使用「改为授权当前库」并重新核对目录和权限。所有连接共用授权。客户端名称由对方上报，不用于鉴权。关闭服务后后续工具调用会被拒绝，已启动的客户端进程可能继续存在。
- MCP 只面向本机可信客户端。进程以当前用户身份运行，不提供网络端口、任意命令或 SQL 执行接口。目录过滤仅约束 DotMorn One MCP，无法限制同一账户下其他应用直接读取文件。
- 设置、空项目登记、加密配置备份、最近 500 条审计及独立服务保存在 DotMorn One 用户配置目录的 MCP 子目录。审计记录包含时间、客户端、工具、结果、耗时和部分成功请求的相对路径，无正文。此目录应保存在笔记库外，不要提交到版本库。
- 服务由客户端按需启动。退出 DotMorn One 后服务仍可工作。服务升级失败时先关闭占用它的客户端，再打开设置测试或修复。计划卸载时，先禁用服务并在各客户端移除配置。便携程序退出不会删除用户配置和 MCP 服务。
- 桌面写队列与同一配置下的服务进程使用共享锁。笔记保存使用修订校验并复用本机历史。其他程序编辑同一文件不受该锁控制。遇到冲突先在 DotMorn One 处理草稿和外部修改，再查询新版本。不要无条件重试创建、追加等操作。

## 30 个工具

| 功能 | 工具 |
| --- | --- |
| 查询 | `vault_info`、`folders_list`、`notes_list`、`notes_search`、`notes_read`、`notes_properties` |
| 知识关联 | `tags_list`、`notes_links`、`notes_backlinks` |
| 维护 | `folders_create`、`notes_create`、`notes_append`、`notes_update`、`notes_rename`、`notes_move`、`notes_trash` |
| 日记 | `daily_get`、`daily_append` |
| 任务查询 | `tasks_list`、`tasks_search`、`tasks_get`、`tasks_today`、`tasks_summary` |
| 任务操作 | `tasks_create`、`tasks_update`、`tasks_complete`、`tasks_reopen`、`tasks_delete` |
| 项目 | `projects_list`、`projects_create` |

参数以 tools/list 返回的 JSON Schema 为准。路径相对库根，笔记含 .md。修改笔记需要最新 revision。任务使用 path、revision、offset 定位，每次写入后重新查询。列表使用 start 和 limit，默认 50 条，最多 200 条。日期采用 YYYY-MM-DD，任务汇总按截止日期和当前状态统计。任务删除仅允许无子任务的独立任务。需要重写引用的移动还需正文编辑权限。

## 开发与验证

原生版从根目录执行 `npm run bootstrap`、`cargo build --locked -p dotmorn-mcp`。协议清单使用 `node apps/desktop/scripts/mcp-contract.mjs` 对照。使用 `node apps/desktop/scripts/mcp-smoke.mjs target/debug/dotmorn-mcp.exe` 在临时库中运行独立服务和两路 SDK 连接。Linux 与 macOS 去掉 `.exe`。Windows 全套验证还会启动应用操作隔离的客户端配置。Rust 实现在 `apps/mcp-server` 与 `crates/dotmorn-core/src/mcp`。

### Electron 回退版

从 apps/desktop 运行 `npm ci`、`npm run build`、`npm test`、`npm run test:mcp` 和 `node scripts/mcp-ui-smoke.mjs`。Windows 使用 Node.js 24 x64 的 SEA 功能构建独立程序，用户无需另装 Node。客户端适配、协议和数据访问代码位于 `apps/desktop/src/mcp`，由 esbuild 生成独立入口。更换构建用 Node 版本时同步更新 `scripts/windows/node-license.txt`。发布前还应在实际使用的客户端版本中验证连接。
