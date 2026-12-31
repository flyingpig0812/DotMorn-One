# DotMorn One MCP · 桌面端

Windows 和 Linux 桌面端随主程序提供独立的 Rust STDIO 服务。启用后，应用将服务程序写入当前配置目录下的 MCP 子目录。

把本机笔记库连接到 AI 客户端。DotMorn One 默认关闭 MCP，首次启用为只读。客户端可以向模型服务发送检索到的笔记和任务。请先用测试库确认授权范围。

Codex 使用 `dotmorn-one` 和 `DotMornOne.Mcp.exe`。升级后若检测到指向旧版 DotTask 的配置，可在「客户端」点击「一键迁移」，核对目标路径后确认。迁移会加密备份配置，保留 `enabled`、超时参数、注释和其他服务。重新加载 Codex 后生效。若同时存在新旧节点、程序路径不明或启动参数不匹配，应用会停止写入。

## 首次使用

1. 打开目标笔记库，进入 **设置 → MCP 与 AI 工具**，勾选「启用服务」。
2. 在「访问权限」选择只读、日常助手或自定义。按行输入库内相对目录，用 / 分隔，例如 `工程/公开`。允许列表留空表示全库，排除优先。建议先设置允许目录。需要独立任务时纳入 `DotMorn One 任务`（旧库可能为 `MyNode 任务`），日记需要 `Daily`。
3. 点击「应用 MCP 设置」并测试服务。该按钮立即保存，退出普通设置时点取消也会保留已应用的 MCP 修改。
4. 在「客户端」等待自动检测，必要时点击「重新检测」，选择一键配置或勾选多个客户端。核对文件路径、变更类型和新增片段，确认后写入。各客户端独立处理，失败项不会覆盖其他项。需要手动配置时，展开对应行复制片段，按客户端格式合并。
5. 重载或重启客户端，按客户端要求确认是否信任该服务。尝试询问「用 dotmorn-one 查看今天到期的任务」。在「调用记录」核对结果。配置成功和实际连接分别显示。客户端可能仅在发起请求时建立短连接。

## 用示例库核对授权

先以只读模式要求客户端「列出今天到期的任务，并附上来源笔记」。在「调用记录」按工具名 `tasks_today` 筛选，核对时间和结果。客户端可能选择其他查询工具，必要时清除筛选查看全部调用。

![示例库只读权限](../assets/screenshots/zh-CN/mcp-permissions.png)

![示例库的只读调用记录](../assets/screenshots/zh-CN/mcp-audit.png)

**退出桌面应用不会撤销授权。** 客户端可以按需启动独立的本地服务。要阻止后续调用，取消勾选「启用服务」，点击「应用 MCP 设置」。移除某个客户端的配置和禁用整个服务是两个独立操作。

## 客户端配置

![隔离环境中的八种可配置客户端](../assets/screenshots/zh-CN/mcp-clients.png)


| 客户端 | 默认位置 | 节点 |
| --- | --- | --- |
| Codex | `~/.codex/config.toml`，支持 CODEX_HOME | `[mcp_servers.dotmorn-one]` |
| Claude Code | `~/.claude.json` | `mcpServers.dotmorn-one` |
| Cursor | `~/.cursor/mcp.json` | `mcpServers.dotmorn-one` |
| VS Code | `%APPDATA%/Code/User/mcp.json` | `servers.dotmorn-one` |
| Claude Desktop | `%APPDATA%/Claude/claude_desktop_config.json` | `mcpServers.dotmorn-one` |
| Gemini CLI | `~/.gemini/settings.json` | `mcpServers.dotmorn-one` |
| Qoder CN 桌面端 | `~/.qoder-cn/settings.json` | `mcpServers.dotmorn-one` |
| Qoder CN IDE | `~/.qoder-cn/mcp.json` | `mcpServers.dotmorn-one` |

### 如何判断检测结果

- **启用服务**控制当前授权库的本地 STDIO 服务。修改后点击「应用 MCP 设置」。授权的工具数量随权限变更。
- **方形复选框**用于批量选择已检测且未配置的客户端。选择、取消、搜索和重新检测均不会写入客户端配置。单独配置前也会显示目标路径和预览。
- **已配置**说明本机条目与 DotMorn One 相符。若标有「已停用」，请在对应客户端启用。迁移和冲突需要单独检查。
- **已连接**依据客户端上报的会话名称与近期心跳显示。名称无法可靠匹配时只在服务卡片中显示会话。测试服务不会产生一条已连接的客户端记录。

Qoder CN 的[桌面连接器](https://docs.qoder.cn/qoder/connectors)和 [IDE 的 MCP 服务](https://docs.qoder.cn/user-guide/guide-for-using-mcp)使用不同配置。请按实际使用的版本选择。两种配置分别备份，均不会修改国际版的 `~/.qoder` 目录。

### 其他 AI 工具

在「客户端」展开「其他 AI 工具」，按英文名称或界面中的中文名称搜索。下列 23 项只做本机检测，不自动配置，也不代表它们都能使用本地 STDIO 服务。

| 类型 | 工具 |
| --- | --- |
| 编程与开发 | Qoder、Qoder IDE、TRAE CN、TRAE、CodeBuddy CN、CodeBuddy、通义灵码、Qwen Code、Kimi Code、Windsurf、Antigravity、OpenCode、GitHub Copilot CLI、Cline、Zed |
| 对话与本地工具 | Cherry Studio、DeepChat、豆包、腾讯元宝、ChatGPT、LM Studio、Ollama、Chatbox |

检测只检查已知程序名、常用安装路径、系统登记和配置痕迹。不会启动这些程序，也不会读取这 23 项的配置正文。应用卸载后仍可能留下配置目录。第三方启动器、自定义路径、远程环境、仅浏览器使用的服务或编辑器中的扩展可能无法识别。应用会将检测结果显示在本机。

显式指定 `DOTMORN_PROFILE` 的测试实例仅检测隔离目录，不查询系统安装登记。客户端重载、信任审批和企业策略由客户端控制。

仅合并 dotmorn-one 节点。同名内容不匹配、配置异常或预览过期时停止。每个客户端仅保留上一次变更前的加密快照，Windows 使用 DPAPI，Linux 使用 Secret Service。恢复前会检查原文件是否又被修改。若文件在上一次配置前不存在，确认恢复会移除新建且未再改动的文件。移除配置仅处理匹配的节点。请勿在客户端正修改配置时同时操作。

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
