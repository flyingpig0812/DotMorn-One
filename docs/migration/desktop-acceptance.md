# Windows 与 Linux 六阶段验收

> 这里保留第一轮预览包的历史结果。后续已复测首屏和 10 万篇检索、复现搜索按键问题，并补充真实 KDE 门户、主题和通知激活测试。当前结论及适用范围见[六项专项复验](desktop-followup.md)。

本记录对应 2026-12-28 的 `refactor/tauri` 工作树。产品版本沿用 0.13.1，Electron 对照来自 `2f051cc`。本轮生成本地预览包，未改正式更新渠道、创建标签或发布 Release。两套宿主均可保留。首屏尚未达标，暂不替换稳定版。

[性能与原始样本说明](performance.md) · [逐次测量数据](desktop-samples.json) · [P01～P50 验收表](acceptance.md) · [历史命令与回退](README.md) · [手动工作流](../../.github/workflows/native.yml)

## 如何体验

| 系统 | 文件 | 使用方式 |
| --- | --- | --- |
| Windows x64 | `DotMorn-One-Tauri-0.13.1-win-x64.exe` | 直接启动，依赖 WebView2。 |
| Windows x64 | `DotMorn-One-Tauri-0.13.1-win-x64.zip` | 解压完整目录后运行其中的程序。 |
| Windows x64 | `DotMorn-One-Tauri-0.13.1-win-x64-Setup.exe` | 预览版安装器，使用独立应用标识。 |
| Ubuntu / Debian 系 x64 | `DotMorn-One-Tauri-0.13.1-linux-x64.deb` | 在测试机上通过系统包管理器安装，以便解析运行库依赖。 |
| Linux x64 | `DotMorn-One-Tauri-0.13.1-linux-x64.AppImage` | 校验 SHA-256 后在本地文件系统赋予执行权限。若 FUSE 不可用，可尝试 `APPIMAGE_EXTRACT_AND_RUN=1`。 |

预览版使用单独的应用配置。笔记库仍指向用户选定的真实目录，建议首次体验使用副本。两个预览构建不要同时操作同一笔记库。便携程序也会写入本地偏好和索引缓存。首次打开库由应用自行准备本地索引，无需执行 SQL。

## 一　启动、内存和退出

- Windows 低内存模式默认启用，在设置的「启动与退出」中切换，完全退出后生效。启动时固定 WebView2 合成选项，主窗口、独立窗与 PDF 打印共用。若特定显卡出现滚动或显示问题，可关闭该选项后重启。
- 带有显式绝对 `DOTMORN_PROFILE` 的测试进程由规范路径区分单实例。不同测试配置互不唤醒，重复启动同一配置仍能唤醒原窗口。测试中未连接个人笔记库。
- Windows 分开测首次内容绘制、控件就绪、索引就绪和无调试连接时的进程树私有内存。Linux 另测 WebKitGTK 的控件就绪、进程树私有页、按比例分摊的共享页和 CPU。口径不同，不能用来直接排序两个系统。
- 在 1,001 篇笔记上，Windows 两种配置的 60 秒私有内存均减少四成以上。首次内容绘制未达到缩短 30% 的门槛。见[完整表格](performance.md)。

## 二　笔记、任务、统计和编辑器

Windows 通过 24 组 WebView2 脚本和两组 MCP 检查，包含分栏、多窗口、Markdown 与 SQL、任务完成和撤销、统计、筛选、附件、导入导出、剪贴板、历史与回收站。切换低内存偏好后复查长文档导航、重启和 PDF 创建。100%、125%、150%、200% 为 CDP 模拟缩放，中文组合输入也用事件模拟。未验证真实输入法候选窗、混合 DPI 多屏和物理打印。

Linux 在 WebKitGTK 中覆盖中文、Emoji、主题切换、双向链接、搜索、代码块、任务完成与撤销、项目筛选、统计、媒体解析与关闭。X11 使用隔离剪贴板。无声设备使用媒体时长和资源释放做断言，未核验扬声器输出。三套主题检查的是控件和行为，未做跨系统逐像素对照。

Windows 的一次并发测试在搜索后关闭时触发未保存提示。隔离复跑五次均未触发。测试增加了磁盘原文、目标行和保存状态断言。完整串行回归通过，随后用交付 EXE 单独连续运行 10 次也全部通过，偶发现象的根因仍不确定。

## 三　文件、索引和恢复

- 用 Windows 写入六份测试文件，Linux 打开同一个临时 Git 库、独立建立索引并新建回复，再由 Windows 回读。包括中文、空格、特殊字符、CRLF 和 LF。原始六份文件逐字节相同，已跟踪文件无差异。测试仓库关闭自动换行转换，结果不涵盖用户自定义 Git 过滤器。
- Linux 区分 `Case.md` 与 `case.md`，拒绝经文件或目录符号链接越界读取。无读取权限时，目标正文未进入搜索结果，恢复权限后可读。此项不代表大小写不同的同名文件可以安全同步到默认大小写不敏感的文件系统。
- 两个平台分别用 1 万、5 万、10 万份临时文件执行后台压力测试，并从真实编辑窗口执行 10 万文件场景。覆盖扫描中打开笔记、暂停和继续、编辑保存、索引完成、搜索与虚拟列表。Windows 进行了 5 轮独立大库测试，含交付 EXE 的最后 3 轮。每轮均完成搜索跳转及末行导航。首次匹配 99,999 篇的广泛查询分别耗时 417、81、97、93 和 113 毫秒，1 轮超出 200 毫秒目标。两端的 10 万文件 Rust 热启动各复用全部 100,000 份记录。Linux 使用临时内存文件系统。
- Windows 验证监听新建和移除目录、冲突保护、回收站和版本恢复。Linux 验证外部改动冲突、安装后资料留存与跨配置切换。

## 四　系统集成

| 项目 | Windows | Linux |
| --- | --- | --- |
| 托盘与快捷键 | 注册和注销快捷键，最小化到托盘，向本次测试进程投递 `WM_HOTKEY`，唤醒并出现「新建任务」。另测二次启动唤醒。 | X11 中用独立 AppIndicator 监听器验证菜单、隐藏、还原和无托盘时的回退。虚拟键盘发送全局快捷键，核对焦点和 200% 缩放。 |
| 提醒 | 到期、稍后提醒和系统权限检查。未验证真实 Windows 通知中心的展示与点击。 | 通过 Dunst 验证通知图标、去重、点击后的逾期列表。纯 Wayland 下未验证全局快捷键。 |
| 文件、登录 | 私有注册表中检查修复、卸载、关联保留和两种登录启动参数。用带空格及中文路径的 Markdown、Canvas、Base 启动程序。 | 临时 HOME 中测试 XDG 登录项及 GIO 三类文件启动。 |
| 边界 | 未改个人默认应用、登录项或实际安装。 | 使用隔离显示服务器，未验证物理桌面的完整登录和注销周期。 |

## 五　MCP、同步、更新和配置

- 两端使用临时 HOME 或临时配置检查 Codex、Claude Code、Cursor、VS Code、Claude Desktop、Gemini CLI 的生成路径、预览和应用，保留第三方配置。Windows 使用 DPAPI，Linux 使用独立 Secret Service。Linux 额外验证独立服务执行位丢失后的修复。配置文件测试不能代表各客户端的完整图形会话。
- MCP 使用 SDK 检查 30 个工具、两名测试客户端、修订冲突、权限撤销和审计。Windows 另用 VS Code CLI 1.151.1 读取并合并隔离配置，用 Codex CLI 0.180.0-alpha.5.1 在桌面退出后连接独立服务，读取到该授权允许的 13 个工具。没有向模型提交笔记。
- 使用隔离的 Git 测试库、Apache WebDAV 和 MinIO 验证同步、冲突与条件写入。Linux 的 WebDAV 与 S3 场景包含 8 MiB + 17 字节的 Unicode 路径文件。未使用生产同步端点或个人账号。
- Windows 通过临时测试签名和回环服务器，从合成的 0.0.1 分别升级 EXE、ZIP 和隔离安装版至 0.13.1，确认重启、笔记、历史、设置与旧程序备份。取消安装后继续运行旧版，替换测试包后拒绝安装并保留编辑。
- Linux 区分 DEB 与 AppImage，使用独立的 `dotmorn-one-tauri-linux.json` 及签名，核验平台、架构、版本、资源名、长度与摘要。调试版在回环环境验证自动下载、推迟、篡改拒绝、重试和 D-Bus `FileManager1.ShowItems` 的目标 URI。通过检验后只定位下载文件，系统安装或替换 AppImage 由用户完成。候选包没有正式信任公钥，界面关闭在线更新并提供发布页入口。测试签名仅在临时环境有效。
- Windows 在设置中预览旧配置、确认迁移、重启进入副本、再次重启切回。Linux 在 DEB → AppImage → DEB 三次启动间，验证旧配置文件不变、主题正确、原始与新写入的笔记均保留。

## 六　构建、安装和分发

| 实测环境 | 已验证内容 |
| --- | --- |
| Windows x64，系统构建 26300 | EXE、ZIP、安装包内主程序校验与启动。用独立注册表和临时安装目录复验安装区段、修复、升级、卸载及重装。未直接在用户系统运行完整安装向导。 |
| Windows 安装包，隔离 Wine 10 | 在两个独立的临时环境内对本轮完整 Setup.exe 分别进行断网静默安装、移走主程序后修复、更新模式卸载、重装及正常卸载，验证保留其他程序的关联、非本副本的自启项和样本笔记。安装载荷仅有 Tauri 分发类型标记与单文件版不同。使用模拟运行时登记跳过 WebView2 下载，未使用个人 Windows 注册表。 |
| Ubuntu 22.04.5、24.04.5、26.04.1 | 三个离线内存虚拟机均完成 APT 安装、模拟旧版升级、修复、卸载和重装，正常 FUSE 与解压两种 AppImage 启动均可用。测试旧包来自上一构建，调整 DEB 版本以触发升级。三台共用 `7.0.0-56-generic` 内核。 |
| Debian 12.15、13.8，Mint 22.3 Xfce | 在隔离的发行版用户空间内运行解包 DEB 和 AppImage。覆盖工作台、输入、媒体、剪贴板、保存、搜索和退出。 |
| Fedora 43 | 在官方容器用户空间内用 Xvfb 运行 AppImage，覆盖同样的交互检查。未生成 RPM。 |
| 纯 Wayland | Ubuntu 24.04 的 Weston 无 X11 会话验证工作台、编辑、任务、主题、媒体和退出。 |

本轮检查了工作流语法，实际运行的是本地原生构建及隔离环境。GitHub 托管运行器、Windows 10、全新 WebView2 安装、系统重启、代码签名和线上升级均待单独验收。其余平台处于暂停状态。

## 复跑入口

先在仓库根目录执行 `npm run bootstrap`，准备 Node.js 24 与稳定版 Rust。按[构建说明](README.md)准备平台依赖，使用临时测试目录，Windows 原生界面测试串行运行。

```sh
npm run typecheck
npm test
cargo fmt --all --check
cargo build --locked -p dotmorn-mcp
cargo test --workspace --locked --no-fail-fast
cargo test --release --locked -p dotmorn-core --test large -- --ignored --nocapture
```

### Windows

```powershell
npm run test:windows
npm run package:windows
```

按命令打印的产物路径选择测试程序。可用 `node apps/desktop/scripts/native-large.mjs <绝对路径.exe> 100000` 复验大库。构建方式与运行器定义见 [Windows 脚本](../../tools/verify-windows.mjs)。完整安装器测试只在一次性 Windows 环境进行。

### Linux

```bash
bash tools/linux/build-jammy.sh
# 将上一步输出的绝对路径赋给 BUNDLE_DIR，使用空的新构建目录。
export BUNDLE_DIR=/path/to/release/bundle
python3 tools/linux/collect.py
(cd "$BUNDLE_DIR/preview" && sha256sum -c SHA256SUMS.txt)
```

下面用 Linux x64 预览包演示。在一次性图形测试环境中执行，依赖安装清单、私有总线和更多场景见[原生工作流](../../.github/workflows/native.yml)。

```bash
export GDK_BACKEND=x11 WEBKIT_DISABLE_DMABUF_RENDERER=1 LIBGL_ALWAYS_SOFTWARE=1
export APPIMAGE_EXTRACT_AND_RUN=1 DOTMORN_TEST_PRIVATE_XVFB=1
image=("$BUNDLE_DIR"/preview/*.AppImage)
probe() {
  xvfb-run -a -s "-screen 0 1512x982x24 -nolisten tcp" dbus-run-session -- python3 -u "$@"
}
probe tools/linux/workbench.py "${image[0]}"
probe tools/linux/large.py "${image[0]}" 100000
probe tools/linux/metrics.py "${image[0]}" --reuse
python3 tools/linux/desktop.py "${image[0]}"
```

工作流的 `check_large` 使用打包校验后的 Windows 单文件 EXE 和从 DEB 解包的 Linux 主程序，分别建立一次性 10 万篇笔记库。可从日志中的 `MEASURED` 行读取真实耗时。`check_minio` 检查本地 S3 服务，`check_upgrade` 演练 Windows 便携版与 ZIP。Linux 自动下载测试使用调试构建和临时签名。不要把签名私钥放入项目目录或打包产物。
