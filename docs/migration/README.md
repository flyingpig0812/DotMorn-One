# DotMorn One 原生架构迁移记录

> 本目录保留 0.13.1 重构期的测试环境和命令。当前入口与平台范围见[项目说明](../../README.md)和 [0.14.0 验收记录](../development/0.14.0/ACCEPTANCE.md)。

本次重构以 0.13.1、Git 提交 `2f051cc` 为对照。阶段编号用于验收，独立预览版沿用原版本号，不触发 GitHub 发布。Electron 工作区与原生预览版各自拥有独立配置目录。对照测试只使用临时笔记库。

[本轮双平台六阶段验收](desktop-acceptance.md) · [逐项验收表](acceptance.md) · [实测指标](performance.md) · [手动验证工作流](../../.github/workflows/native.yml)

## 当前验证范围

本轮只验证 Windows x64 和 Linux x64。macOS、Android、iOS 与 ARM64 暂停，下面保留各平台的历史命令与结果。桌面工作流仅支持手动触发，默认检查 Windows 和 Linux，可另选 `check_large`、`check_upgrade` 和 `check_minio`。它不会创建标签或发布 Release。

Windows 可在「设置 → 启动与退出」切换低内存模式，完全退出后生效。Linux 构建按 DEB 和 AppImage 分别验证更新资源，签名校验成功后可打开下载目录。当前预览包没有配置正式更新公钥，无法在线升级，详见[使用与复测说明](desktop-acceptance.md)。

## 可复核的起点

| 项目 | 基线 |
| --- | --- |
| Windows x64 | Electron 45.4.1，React 19，TypeScript，CodeMirror |
| 业务调用 | 36 个渲染层文件曾直接使用 `window.desktop`，共 106 处 |
| 桌面协议 | 124 个请求、12 个事件、1 个单向发送，见 `apps/desktop/tests/fixtures/platform-v0131.json` |
| 原始自动化测试 | 182 项通过，0 失败 |
| 真实数据 | 笔记、白板、视图、附件保留原文件。索引允许丢弃。草稿、快照与统计记录不可作为索引清理 |

## 分阶段验证

### P01～P05　隔离平台协议

前端从 `apps/desktop/src/platform/index.ts` 选择宿主。领域接口由 `domains.ts` 拆分，Electron 的 preload 与 Tauri 适配器共享 `transport.ts` 提供的旧版调用签名。契约测试核对全部名称及路径参数，实际可用性还需各功能集成测试。

### P06～P10　双宿主与原生入口

Cargo 工作区通过 Tauri 2 命令按域接收请求。文件、索引等服务可不启动窗口独立运行。预览版使用 `app.dotmorn.one.preview`，保留稳定版配置。测试通过 `DOTMORN_PROFILE` 指定临时目录，并为 WebView2 指定独立缓存。生产构建不启用测试端口。两个入口的启动、原生主题、最大化、还原和关闭通过本机测试。

### P11～P15　文件安全与恢复

文件选择器授权根目录，最近列表仅重新打开已授权路径。目录和每个路径段逐级检查。每库独立跨进程写锁，旧会话进入写锁后复查状态。保存使用原始 UTF-8 字节摘要、历史快照、同目录临时文件、刷新、再次校验和替换。外部程序不遵循写锁时，最后一次校验与系统替换之间仍存在极短竞争窗口。

临时库测试覆盖 BOM、CRLF、中文、Emoji、非 UTF-8、冲突、草稿版本、链接改写、目录回收与还原、删除前复核、媒体与分片上传。Windows WebView2 实际打开中文笔记，使用 CodeMirror 输入并保存，以独立文件读取校验结果。

### P16～P20　后台索引

- 每个库有独立的调度器、取消序号及扫描进度。先返回工作区，再分批枚举。普通读写不等待完整索引。
- 仅对缓存未命中的文件并行读取和解析。每批同时限制文件数与输入字节总量。均衡模式最多 8 路、8 MiB，高性能模式最多 12 路、16 MiB，节能模式 1 路、4 MiB，手机最多 2 路、4 MiB。实际并发还受可用处理器数限制。SQLite 写入仍由索引线程串行处理。每个批次重新验证文件路径和版本，暂停、取消与切库在读取期间生效。
- 按 256 条分发目录分支。前端只追加未接收的批次，切换时丢弃旧序号。底部进度由事件推动，轮询补齐丢失的更新。
- SQLite 自动初始化仅针对当前预览版拥有的全新索引文件，目录位于应用配置的 `index-rust/<库标识>`。不改写旧版 v39 缓存。遇到陌生文件、权限错误或损坏会保留原文件、标记问题并降级检索。
- 长词使用 FTS5 trigram。单字、双字以 Unicode 标量及相邻二元组做精确匹配。极端多样化的超长文本保留逐文档匹配回退。检索先返回行号，按相关度分页后才读取摘要。暂停、取消、重建、排除目录、监听移除、关闭库均使用隔离测试。
- 文件树先按折叠和筛选状态生成可见路径，再对整个列表只挂载窗口附近的行。编辑、定位、多选与键盘焦点跨窗口保留。链接按标题或路径首次查找时建立对应映射。
- WebView2 测试包含 1,001 篇搜索跳转与目录监听、4,000 篇跨目录定位及 1 万和 10 万篇真实窗口检查。另有 1 万、5 万、10 万篇 Rust 服务压测。详见[性能记录](performance.md)。

### P21～P25　知识库、任务与统计

使用共用样本比对 Markdown 行、UTF-16 偏移、任务日期、嵌套、标签和链接。批处理先预览并验证修订，单个文件写入保留旧版格式。完成记录只计入有时间依据的数据。应用启动时依据笔记修订核对中断的统计事件，撤销后复核消重。属性与数据库视图的 YAML 格式保留、公式和编辑规则继续使用共享 TypeScript 代码，Rust 管理快照、权限和写回。

### P26～P30　MCP

桌面构建脚本先构建 `apps/mcp-server`，将独立程序嵌入桌面程序，在启用时校验并写入预览配置。服务通过标准输入输出运行，使用当前用户身份。默认关闭，授权的库、允许范围与桌面正在编辑的文件会在操作时重新核对。客户端配置采取先预览、再确认、保留加密快照的方式。更换应用配置后须重新授权。验证使用两个 SDK 客户端和六种本地配置样本，未接触个人客户端设置。另在关闭桌面后启动本机 Codex CLI，使用独立的临时 HOME 和配置验证 13 个授权工具。应用没有创建聊天或发起模型调用。详见 [Codex App Server 的 MCP 发现接口](https://developers.openai.com/codex/app-server)。

### P31～P35　同步与异常处理

默认本地保存。桌面可选外部目录、WebDAV、S3 兼容服务或系统 Git。通过预览令牌校验本地和远端是否变化，写入后再更新基线。移动端提供手动 WebDAV。真实 Git 测试只使用临时仓库和本机裸仓库。WebDAV、S3 使用本机回环夹具验证取消、失败、过期操作和冲突，并用 Apache 与 MinIO 验证实际的条件请求、分片上传、冲突与回读。生产服务、代理策略和大范围真实数据联调留待部署环境验证。

### P36～P40　桌面平台与打包

窗口关闭先经过编辑器保存确认。测试包括单实例唤回、托盘设置、独立编辑窗、快捷键、提醒状态、文件打开队列、剪贴板与导出。自动更新清单独立区分运行时、版本、平台与通道，验证原始签名与资源摘要。未配置可信更新公钥的本地预览包不自动检查更新。Windows 的单文件 EXE 和 ZIP 均使用系统 WebView2，配置与笔记不会封装在 EXE 内。安装包在 Windows 临时目录解包，校验主程序并实际启动。NSIS 使用预览版专属的 [OpenWithProgids](https://learn.microsoft.com/en-us/windows/win32/shell/how-to-include-an-application-on-the-open-with-dialog-box) 登记三种文件，仅添加“打开方式”。本轮用最终安装包在断网的 Wine 10 临时前缀中两次验证完整流程，覆盖安装、缺失主程序后的修复、更新模式、正常卸载及重新安装。逐项核对既有默认应用和第三方编辑器登记。对照安装包内主程序摘要，单文件 EXE 与安装版仅分发类型标记不同。该测试用占位的已安装运行时记录跳过 WebView2 下载，不覆盖 Windows 运行时安装、系统重启或资源管理器交互。原生 Windows 安装测试只在一次性的 GitHub 托管运行器中启用，本机已验证保护条件会拒绝运行。

#### Windows 登录项归属

- [应用登录设置](../../apps/desktop/src-tauri/src/login.rs)只在当前用户的 Run 键登记带引号的完整程序路径和 `--dotmorn-one-login`。即使启动进程可以写入机器级注册表，也不会新建机器级登录项。应用尊重任务管理器的禁用设置。
- 关闭自启或普通卸载时，仅处理路径相符且完整参数为 `--dotmorn-one-login` 或旧版 `--dottask-login` 的项。若同名项指向其他副本或含附加参数，应用保留它。升级模式保留原项。历史机器级项可能需要管理员权限，应用不自行提权。无权清理时，设置页返回错误，卸载器在详细日志中提示。
- `cargo test --locked -p dotmorn-one --lib login::` 使用两个临时注册表文件，不重定向其他测试进程。设置 `DOTMORN_PROFILE` 的应用实例禁止改动系统自启。
- 维护 [NSIS 模板](../../apps/desktop/src-tauri/windows/installer.nsi) 时以 Tauri CLI 2.13.1 的原始模板作为对照，保留 [原许可](../../apps/desktop/src-tauri/windows/LICENSE-tauri.txt)。审查卸载阶段的更新条件和 [DotMornWithdrawLogin 宏](../../apps/desktop/src-tauri/windows/open-with.nsh)，重新生成 NSIS 后执行 `pwsh -NoProfile -File tools/windows/check-setup.ps1`。只按名称删除 Run 值会误删另一个安装目录的配置。

### P41～P45　配置兼容与切换

读取旧配置的预览清单，验证旧品牌目录、文件结构、备份及统计记录。迁移不修改原配置。测试在三个独立进程中完成预览、重启进入迁移副本、再重启退回原配置。性能对比见[实测记录](performance.md)。本分支默认使用 Tauri。稳定发布继续沿用 Electron，本轮内存达到目标，首屏仍未满足切换条件。

### P46～P50　历史跨平台验证

- Windows 已验证三种输出。`native-portable` 在两份独立配置间用本机 WebDAV 夹具上传、下载与移动端相同的 6 个文件，核对两份副本的原始字节、全文检索和再次预览。Linux 的同一批 DEB 和 AppImage 已在 Ubuntu 22.04.5、24.04.5、26.04.1 的隔离用户空间完成安装与运行复验，三台测试机使用同一内核。
- Android 已生成 ARM64 和 x86_64 调试 APK。Android 16 x86_64 模拟器已验证系统目录选择、取消与撤销、预览、输入、重启、任务、统计及 WebDAV。后续曾另用模拟器转译验证 ARM64 包，未覆盖 ARM64 真机。
- macOS 的 Intel 和 Apple 芯片、iOS 的设备和模拟器目标共生成 14 份 Rust 静态库归档（`.rlib`），检查了 Mach-O 目标架构与平台标识。macOS 独立 MCP 通过目标检查。Swift 文件交换模块在 Linux 上编译并执行测试。两端均需 Mac、Xcode 及对应 SDK 完成应用构建及系统交互验收。
- [原生验证流程](../../.github/workflows/native.yml)是手动工作流，只生成短期预览构建产物。没有触发远程构建、创建标签或发布新版本。正式分发还需各平台签名、安装升级和稳定渠道验收。

## 切换与回退

1. 退出旧应用，另存笔记库及旧配置的备份。初次试用请选择**库副本**。独立配置不会阻止两个版本打开同一份 Markdown 文件。
2. 在原生预览版选择“设置 → 偏好迁移 → 预览迁移”，核对来源和范围。确认关闭旧版且完成备份后创建迁移副本。下次启动才切换。导入工作区路径时可能仍指向原笔记库，需要核对实际目录。
3. 首次进入请对照草稿、统计历史、偏好和附件。设置同步与 MCP 时单独确认授权。首次索引可能在后台运行，无需手动执行 SQL。
4. 需要退回配置时，在同一页面选“切回上一份配置”，确认并重启。要恢复旧程序，彻底退出预览版后运行原 Electron 程序，或在根目录运行 `npm run dev:electron`。
5. 配置回退不会撤销写入笔记库的文件。若需撤销正文修改，请按文件核对历史或备份。请勿直接以旧库整目录覆盖新库。

## 本机复跑

使用 Node.js 24、npm、Git、稳定版 Rust 和本机 Tauri 编译依赖。Windows 还需要 Visual Studio C++、PowerShell 7 与 WebView2。测试使用新建的临时目录，不要指定个人笔记库。所有命令从 Git 工作区根目录执行。

```powershell
npm run bootstrap
npm test
cargo fmt --all --check
cargo clippy --workspace --all-targets --locked -- -D warnings
cargo build --locked -p dotmorn-mcp
cargo test --workspace --locked --no-fail-fast
npm run test:windows
npm run package:windows
npm run test:desktop
npm run build:electron
npm run test:electron
```

Windows 的 `npm run test:windows` 需要可交互桌面、可用的回环端口与可用的测试快捷键。选择器、手机布局和更新场景依赖调试版的隔离接口。若已准备好两个调试程序，可执行 `npm run test:windows -- --built`。脚本尊重 `CARGO_TARGET_DIR`。请把 `TEMP` 与 `TMP` 指向 Git 仓库之外的本机临时目录。若临时笔记库位于源码仓库内部，初始化 Git 的测试会触发嵌套仓库保护。在 `native-memory` 场景中不要移动鼠标或操作窗口。它会等待主窗口无输入超过 30 秒，检查 WebView2 的内存目标，输入后再读取文件。旧版运行时缺少该接口时单独报告跳过。

使用 `./tools/windows/check-tauri.ps1 -Artifacts <构建输出目录>` 核对三份 Windows 载荷。以同一台计算机上的两个发布模式 EXE 测量性能。下列每条命令分别运行五对样本，启动时会自动创建临时笔记库。

```powershell
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 5 1000
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 5 1000 --reuse
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 5 1000 --paint
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 5 1000 --paint --reuse
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 3 1000 --idle
node apps/desktop/scripts/compare-windows.mjs "<Electron 路径>" "<Tauri 路径>" 3 1000 --idle --reuse
```

`--paint` 延后连接调试协议，从当前文档读取浏览器的首次内容绘制记录，并按进程启动的时间基准计算。若绘制晚于连接尝试，脚本拒绝该次结果。默认模式检查可见控件、索引、查询和进程树，不混用这两类计时。复用配置及绘制测试先各做一对预热，统计时排除第 0 轮。

`--idle` 使用默认浏览器参数，不连接调试协议。保持测试窗口可见，采样期间不要输入。每轮在进程启动后的 8、30 和 60 秒采集整棵进程树，关闭窗口后核对临时库与索引。`--reuse` 先各预热一次。脚本在每个采样点报告实际耗时，超出计划时刻 2 秒即报错。不能与 `--paint` 同时使用。

```powershell
cargo test --release -p dotmorn-core --test large -- --ignored --nocapture
```

单独的压测依次创建 1 万、5 万和 10 万篇临时文件、索引和对照目录。测试回收自身创建的临时数据。耗时取决于机器及存储环境。

如需验证实际窗口，可用 `node apps/desktop/scripts/native-large.mjs "<Tauri 发布模式 EXE>" 100000`。同一命令把末尾参数改为 `10000` 可缩小规模。脚本在临时目录生成数据，确认文件树可提前使用，暂停与恢复任务，输入中文和 Emoji 并立即保存。随后核对索引完成事件、检索计数、搜索跳转和原文件字节。该压力用例耗时较长，需保持测试窗口在前台，不包含在默认快速回归中。

### 复验 Windows 更新

先完成 `npm run package:windows`。在 Windows x64 可交互会话中执行 `npm run test:upgrade`。该项也可在手动原生工作流中单独勾选。测试脚本在临时目录复制当前源代码，只在副本内切换版本标识，编译两份含一次性更新公钥的发布模式程序。私钥只用于本次测试进程内的签名。测试不会访问正式更新通道，使用的旧版本号仅用于验证升级顺序。

- 便携 EXE 和 ZIP 各走一遍稍后安装、继续输入、确认安装、保存、旧进程退出、独立更新程序校验和写入。保留配置副本与旧程序。测试关闭自动重启选项，随后由脚本启动新程序核对版本、原始笔记字节、历史和确认状态。
- 第一轮先在确认前改动测试包，验证拒绝安装、保持旧窗口可用、编辑内容已保存。测试结束只回收自身创建的临时目录。另行使用 `.verify/upgrade-target` 缓存编译依赖，交付目录的程序不受影响。
- 登录项和安装逻辑使用私有注册表与临时文件验证，未在本机登记自启、切换默认应用或执行生产更新。安装版需在一次性 Windows 环境继续验证。

### Linux 构建与兼容性

对外提供的 Linux x64 候选包以 Ubuntu 22.04 和 glibc 2.35 为兼容基线。使用已完成 `npm run bootstrap` 的 Linux x64 工作区、Docker、Node 24 和 Rust 工具链执行 `bash tools/linux/build-jammy.sh`。脚本在 Ubuntu 22.04 容器内安装编译依赖，切换为普通用户构建，产物写入单独的 `target/linux-22.04-*/release/bundle`。按脚本最后打印的位置选择本次目录。容器需要访问 Ubuntu 和项目依赖源。

已经在 Ubuntu 22.04 构建环境内时，可直接执行 `npm run package:linux`。该命令和容器入口都会执行 [ABI 检查](../../tools/linux/check-abi.py)。脚本需要 Python 3、binutils 和 dpkg，扫描内置 MCP 程序、DEB 和 AppImage 中 ELF 文件的版本需求，核对 DEB 的 libc6 依赖，并拒绝高于基线的强依赖。仅在较新系统上构建后手动修改依赖声明，无法解决旧系统的加载错误。该检查不能替代实际安装、FUSE 挂载和窗口测试。

### 复验桌面集成

Windows 的 Codex 和 VS Code 联测为可选项。以下命令只在当前测试会话提供已安装的 CLI 绝对路径。测试从临时笔记库创建授权，启用桌面内置 MCP，关闭桌面后对照 SDK 与 Codex 实际发现的工具。另使用 [VS Code 命令行](https://code.visualstudio.com/docs/configure/command-line)在临时用户配置中合并额外条目，核对原有服务和 DotMorn One 服务均得到保留。未启动 VS Code 聊天，也未确认其实际工具调用。省略某个环境变量即可跳过对应 CLI。

```powershell
$env:DOTMORN_TEST_CODEX = (Get-Command codex.exe -CommandType Application).Source
$env:DOTMORN_TEST_VSCODE = (Get-Command code.cmd -CommandType Application).Source
node apps/desktop/scripts/native-mcp.mjs target/release/dotmorn-one.exe
```

Linux 的 DEB 打包按 [Tauri 的 Debian 配置](https://v2.tauri.app/distribute/debian/)附带 [共享 MIME 类型定义](https://specifications.freedesktop.org/shared-mime-info-spec/latest/ar01s02.html)。测试在临时 HOME 验证 GIO 的三种文件类型、唤回窗口、自启登记与撤销。在私有显示器与会话总线上使用 Dunst 检查通知标题、条数、默认操作及跳转。旧版 Dunst 没有计数与历史命令时，会在私有总线上用 `dbus-monitor` 核对实际通知和点击回调。需要的桌面依赖见 [Linux 工作流](../../.github/workflows/native.yml)。

```bash
export APPIMAGE_EXTRACT_AND_RUN=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11
export WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1
# 容器构建时先将 bundle 设为脚本打印的绝对目录
bundle="${bundle:-target/release/bundle}"
preview="$(mktemp -d)"
dpkg-deb -x "$bundle"/deb/*.deb "$preview"
xvfb-run -a -s '-screen 0 1512x982x24' dbus-run-session -- python3 tools/linux/xdg.py "$preview"
python3 tools/linux/notifications.py "$bundle"/appimage/*.AppImage
```

### 在 Linux 复验手机与桌面互传

需要 Ubuntu 桌面构建依赖、Xvfb、WebKitWebDriver、GStreamer、JDK 17、Android SDK/NDK 以及专用测试模拟器。工具包和环境变量见原生验证工作流。首次运行执行 `npm run init:android`，然后执行 `npm run package:android`、`python3 tools/android/check.py`。如需联测 Linux，请按上方的构建步骤准备同一批 AppImage。检查脚本会把通过验证的 APK 放入 `output/android`。

仅使用命名为 `dotmorn-ci` 的可丢弃 AOSP 模拟器。下列示例假设它已在 5576 端口启动，语言为英语。测试只在模拟器的 Documents 下创建随机样本目录，测试后可移除整个测试模拟器。不要指向个人手机。

```bash
export ANDROID_SERIAL=emulator-5576
adb -s "$ANDROID_SERIAL" install --no-streaming output/android/DotMorn-One-x86_64-debug.apk
export APPIMAGE_EXTRACT_AND_RUN=1 LIBGL_ALWAYS_SOFTWARE=1 GDK_BACKEND=x11
export WEBKIT_DISABLE_DMABUF_RENDERER=1 NO_AT_BRIDGE=1
bundle="${bundle:-target/release/bundle}"
export DOTMORN_ANDROID_PEER="$(realpath "$bundle"/appimage/*.AppImage)"
npm run test:android
```

Android 在本机 WebDAV 夹具内写入六份样本和一份完成任务。Linux 从自己的空库下载，核对每个字节、已完成任务和无变化的下一次预览，再新建笔记并上传。手机重启后读取新笔记并清除测试凭据。不设置 `DOTMORN_ANDROID_PEER` 时只测试 Android 和回环服务。

### 在 Linux 复验本机存储服务

需安装 Ubuntu 的 `apache2-bin`、`apache2-utils`、curl 与可执行的 MinIO 服务端，使用普通用户。测试脚本只监听 127.0.0.1，按次生成临时账号和数据，不读取个人配置。四份隔离配置依次执行初始上传、下载后编辑、双端合并和回读，再检查该服务器能否安全执行条件删除。测试附件为随机字节，尺寸为 8 MiB + 17 字节。

```bash
export APPIMAGE_EXTRACT_AND_RUN=1 GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1
export NO_AT_BRIDGE=1 WEBKIT_DISABLE_DMABUF_RENDERER=1
bundle="${bundle:-target/release/bundle}"
for provider in webdav s3; do
  xvfb-run -a -s '-screen 0 1512x982x24' dbus-run-session -- python3 -u \
    tools/linux/providers.py "$bundle"/appimage/*.AppImage "$provider"
done
```

复验环境为 Ubuntu 22.04、Apache 2.4.52 与 MinIO 提交 `7aac2a2c5b7c`。两种服务均不随应用分发。测试脚本通过 curl 创建一次性 S3 桶。使用系统自带 curl 7.81.0 时，这一步收到 HTTP 403，应用尚未启动。在同一环境仅为测试进程提供 curl 8.18.0 后，建桶和所有应用侧检查通过。可在临时环境单独配置测试用 curl，日常 S3 同步由 Rust 客户端处理。

Linux 验证作业默认检查 Apache，勾选 `check_minio` 可添加实际 MinIO 检查。其他服务器可能使用不同的校验机制，测试结论不外推到未验证的生产环境。

### Apple 环境验收

在配有 Xcode 的独立 Mac 上执行 `npm run package:macos` 和 `python3 tools/macos/smoke.py target/release/bundle`，检查应用标识、DMG、启动及临时库。Intel 与 Apple 芯片需分别测试。另需验证文件打开事件、Cmd+Q、菜单、钥匙串、权限、签名和公证。

iOS 需要 Xcode、模拟器运行时、XcodeGen、CocoaPods 及 Rust 设备和模拟器目标。运行 `npm run init:ios`、`npm run package:ios` 和 `npm run test:ios`。脚本创建并回收专用模拟器，核对启动、重启、共享样本与截图。还需实测文档提供器授权、书签过期、撤销、云文件离线和设备恢复。
