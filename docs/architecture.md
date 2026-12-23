# 工程结构与跨平台计划

仓库按应用、共享逻辑和交付工具分层。Windows、macOS、Linux 共用桌面应用。当前已有 Windows x64 构建链，其余平台尚未实现和验证。

参见[五平台开发计划](cross-platform-roadmap.md)，了解候选框架、原型验收条件与版本路线。

```text
apps/
  desktop/
    src/
      main/         Electron 主进程、文件系统、同步与原生能力
      preload/      向渲染进程暴露受限的 IPC 接口
      renderer/     React 界面、编辑器和任务视图
      shared/       桌面进程之间的契约与桌面适配
    public/         图标等资源
    scripts/
      windows/      Windows 目录打包、单文件与安装程序
    tests/          桌面、文件操作和共享逻辑的集成测试
    package.json    桌面版本号与依赖入口
    package-lock.json
packages/
  core/
    src/            纯 TypeScript 规则
tools/
  windows/          源码与程序目录归档校验
docs/               使用、实现和验证记录
.github/            问题与合并请求模板
```

## 依赖方向

- 应用依赖共享逻辑。`packages/core` 只处理输入和返回结果，不导入 Electron、Node 文件系统、DOM 或应用界面。周期日期、重复任务标记与逐行差异算法各保留一份实现。
- 现有桌面调用通过 `src/shared/task-recurrence.ts` 和 `src/shared/line-diff.ts` 转发。只修改共享包中的算法，保留旧笔记的标记格式。桌面源码和测试在仓库内直接引用共享源码，开发和归档都需要整个仓库。
- 桌面应用独立锁定依赖。根目录的 npm 命令通过 `--prefix apps/desktop` 转发，运行时依赖清单和平台打包脚本均从桌面目录读取。新增桌面依赖时在该目录更新清单和锁文件。
- 平台适配负责权限、文件读写、凭据存储、通知和更新。跨端共享格式应通过无真实用户内容的样例验证。只有第二个客户端确实需要一组逻辑时，再拆出新的共享包。

## 平台落点

| 平台 | 代码位置 | 接入前需要验证 |
| --- | --- | --- |
| Windows x64 | `apps/desktop/scripts/windows/` | 可执行文件、路径和文件锁、通知、更新与签名 |
| macOS（规划） | `apps/desktop/scripts/macos/` | Intel 与 Apple 芯片、权限、应用包签名与公证 |
| Linux（规划） | `apps/desktop/scripts/linux/` | 发行包、桌面集成、密钥环与大小写敏感路径 |
| Android、iOS（规划） | 优先评估 `apps/mobile/` 下的 `android/` 与 `ios/` | 文档授权、沙盒、离线编辑、后台同步、恢复与冲突 |

移动端框架尚未选定。若采用两个原生客户端，分别放在 `apps/android/` 和 `apps/ios/`，通过格式样例测试保持兼容。仅在客户端开始开发时创建相应目录。桌面各系统使用同一份产品版本，移动端上线后按实际发布节奏独立管理版本和构建号。

## 验证与归档

开发命令见[项目首页](../README.md)。在 `apps/desktop` 下可以单独运行 `node scripts/compatibility-sample.ts` 或 `node scripts/sync-benchmark.mjs`。有关同步实现见[同步架构](sync-architecture.md)。

Windows 下从 Git 工作区根目录运行以下 PowerShell 命令，生成源码包并逐项校验。目标目录中不能已有同名归档。

```powershell
./tools/windows/bundle.ps1 -Kind source -Destination ./release
```

归档限定在指定目录，包含已跟踪文件和 Git 未忽略的新文件。发布前请先复核清单。新增应用、共享包、公共配置或文档目录时检查归档清单。构建输出、本地配置、用户数据、依赖和签名材料不得加入源码包。
