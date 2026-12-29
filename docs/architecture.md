# 桌面架构与工程结构

桌面版发布目标为 Windows 和 Linux x64。Tauri 2 承载 React 与 CodeMirror，默认配置目录使用应用标识 `app.dotmorn.one`。旧版配置不自动迁移。移动工程保留，暂停分发。

[桌面模块开发指南](architecture/desktop-modules.md) · [双平台验收](development/0.14.0/ACCEPTANCE.md) · [历史性能测量](migration/desktop-phase-one.md)

## 模块与职责

| 路径 | 职责 |
| --- | --- |
| `apps/desktop/src/renderer` | 桌面笔记、任务、统计、工作区和设置，按需加载编辑器及大型预览 |
| `apps/desktop/src/mobile` | 移动端独立导航、编辑、任务、统计、目录副本与手动同步 |
| `apps/desktop/src/platform` | 领域接口、事件订阅、宿主选择、二进制传递与错误转换 |
| `apps/desktop/src/shared`、`packages/core` | TypeScript 契约、视图与格式规则，供 React 与对照测试使用 |
| `apps/desktop/src-tauri` | Tauri 命令、系统对话框、窗口、菜单、提醒、更新与平台白名单 |
| `apps/mcp-server` | 独立标准输入输出服务。与桌面共享授权、写入和任务规则 |
| `crates/dotmorn-core` | 笔记库会话、权限校验、任务与知识库应用服务、移动库及 MCP |
| `crates/dotmorn-vault` | 路径约束、文件锁、原子写入、修订标识、历史、附件与 Markdown 解析 |
| `crates/dotmorn-index` | 后台调度、监听、分批枚举与检索 |
| `crates/dotmorn-storage` | SQLite 缓存、完成历史及系统凭据保护 |
| `crates/dotmorn-sync` | 按库隔离的同步会话、冲突确认、WebDAV、S3 与桌面 Git |
| `crates/dotmorn-update` | Windows、Linux [统一更新协议](architecture/updates.md)、签名及文件校验，Windows 安装恢复 |
| `crates/tauri-plugin-vault-access` | Android 目录授权与 Keystore，iOS 文档选择、书签与文件协调 |
| `apps/desktop/tests/reference/main`、`apps/desktop/tests/reference/mcp` | Node.js 协议对照与测试样本，仅用于验证，生产代码禁止导入 |
| `tests/fixtures`、`tools` | 公共文件样本、平台构建、实机与模拟器回归 |

## 一次保存如何落盘

1. React 从平台接口提交相对路径、文本、原始修订和所属库。原生窗口通过具名命令进入 Rust。窗口不取得任意文件读写权限。
2. 当前会话核对库、路径与文件类型。对库取得跨进程写锁后复查会话、修订和文件状态。MCP 使用相同的文件规则，并额外检查允许目录与桌面正在编辑的路径。
3. 保存历史，写同目录临时文件并刷新，复核原文件后替换。若外部文件已变化，调用方收到冲突提示。外部编辑器不参与本应用的锁，最终检查到系统替换之间仍有竞争窗口。
4. 成功后刷新索引、统计及同步状态。任务定位跨语言时使用 UTF-16 位置，改写文件前核对原行。缓存可以重建，统计记录、草稿、回收站与历史需要单独保护。

## 扩展约定

- 优先修改领域服务及其测试。新增宿主能力需同时检查平台适配、Tauri 权限和移动端允许范围。
- TypeScript 规则可以留在共享模块，例如数据库视图的表达式计算。文件快照与带修订的提交由 Rust 管理。双端共有的文本算法用同一组样本核对。
- 桌面命令先编译独立 MCP，再嵌入宿主。移动包只包含移动页面与相应许可。Android Studio 和 Xcode 工程由 Tauri 生成，避免直接编辑 `src-tauri/gen`。
- 版本由 `apps/desktop/package.json`、`Cargo.toml` 和 `apps/desktop/src-tauri/tauri.conf.json` 共同约束。改版前核对版本和锁文件。PR 构建不会创建发布或标签。

## 开发与源码归档

日常命令见[本地构建](../README.md#本地构建)。原生验证入口为 [native.yml](../.github/workflows/native.yml)，标签构建通过 [release.yml](../.github/workflows/release.yml) 复用相同作业。各平台构建与测试基于隔离样本，详见[验收记录](development/0.14.0/ACCEPTANCE.md)。

Windows 下从 Git 工作区根目录运行以下 PowerShell 命令，生成源码包并逐一校验文件。目标目录中不能已有同名归档。

```powershell
./tools/windows/bundle.ps1 -Kind source -Destination ./output/source
```

清单来自指定源码目录下的已跟踪文件。脚本会检查必需的 Cargo 工程、移动端插件、测试样本以及每项归档摘要。发布前需要复核清单和解压构建。请勿把真实笔记、凭据、构建缓存或签名材料放进源码目录。
