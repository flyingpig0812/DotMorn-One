# 更新记录

## 0.14.1 · Windows 与 Linux 统一更新

[版本说明与下载](docs/releases/v0.14.1.md) · [更新协议](docs/architecture/updates.md)

- 两个平台共用一份签名清单。按系统、架构、安装方式和最低版本验证安装包，校验大小与 SHA-256。
- 更新失败时可直接打开官方发布页。仅本版额外提供 v0.14.0 识别的两组过渡清单。
- 公开发行从 v0.14.0 起保留。更早版本请先备份，再手动迁移。参见 [Electron 历史记录](docs/archive/electron/README.md)。

## 0.14.0 · Tauri 2 与 Rust 桌面版

**[下载 Windows 和 Linux x64 发行包](https://github.com/flyingpig0812/DotMorn-One/releases/tag/v0.14.0)** · [完整版本说明](docs/releases/v0.14.0.md) · [架构与模块职责](docs/architecture/desktop-modules.md)

### 升级前请阅读

本版使用独立的应用配置目录。请保存并退出旧版，备份整个笔记库和附件，手动下载并先用副本验证。旧版偏好、历史、凭据、启动项和 MCP 授权不会自动导入。请在核对笔记、任务和附件后重新配置同步，避免两个版本同时写入。

### 桌面与工作台

- 从 Electron 迁移至 Tauri 2。Windows 使用 WebView2，提供 Setup、单文件 EXE 和 ZIP。Linux 使用 WebKitGTK，新增 DEB 和 AppImage。
- 大库分批加载文件树并在后台建立索引。扫描期间可以编辑、保存、暂停与继续。持久化索引自动创建和升级，支持 SQLite FTS5 与内存检索。
- 主文档与分屏共用保存协调逻辑。检查编辑器身份、输入法组合状态和外部修订，防止搜索跳转、切库或自动保存时误写旧内容。
- Windows 支持登录启动、托盘及提醒激活。Linux 按 X11 或 Wayland 选择快捷键处理方式，支持门户授权状态变化。

### 架构与维护

- React 19、TypeScript 和 CodeMirror 6 工作台按功能拆分。应用层统一协调文档、导航与会话。抽取通用组件、日期及大小格式化、下载和错误处理。
- 文件、检索、存储、同步和更新分别由 Rust 模块负责。任务解析与改写、同步比较与执行、桌面窗口与托盘分别拆分。独立 MCP 进程与桌面共享库权限和文件写入规则。
- 旧 Node 对照实现移至测试目录。增加依赖方向与循环检查，补充设置分类、白板异常保护和任务落盘的桌面回归。
- 两个平台分别校验 Ed25519 签名的更新清单和 SHA-256 文件摘要。详见[本地验证与性能边界](docs/development/0.14.0/REFACTOR.md)。
