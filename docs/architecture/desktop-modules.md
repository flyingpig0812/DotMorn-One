# 桌面模块开发指南

本文路径默认相对 `apps/desktop/src/`。先按行为找到模块，再看它需要的状态、宿主接口和测试。完整工程关系见[桌面架构](../architecture.md)，重构前后数据见[回归记录](../development/0.14.0/REFACTOR.md)。

## 修改入口

| 要修改的行为 | 首先看 | 容易遗漏的验证 |
| --- | --- | --- |
| 启动、切库、工作台布局 | `renderer/main.tsx`、`renderer/app/AppShell.tsx`、`renderer/app/useWorkbench.ts`、`renderer/features/workspace/` | 关闭库再打开、旧请求迟到、主题首帧 |
| 主编辑区和弹窗 | `renderer/app/WorkArea.tsx`、`renderer/app/AppDialogs.tsx` | 分屏焦点、关闭对话框、未保存状态 |
| 编辑与保存 | `renderer/features/editor/useDocumentSave.ts`、`useAutoSave.ts`、`features/tabs/`、`features/recovery/` | 输入法组合、外部冲突、待写入时切页、草稿恢复 |
| 搜索、索引和文件树 | `renderer/features/knowledge/SearchDialog.tsx`、`features/background/`、`features/files/` | 暂停与继续、搜索跳转后编辑、海量文件虚拟滚动 |
| 任务清单 | `renderer/features/tasks/TaskCenter.tsx` 和同目录功能 Hook | 分页、勾选与撤销、拖放、手动新建后重开 |
| 设置和主题 | `renderer/features/settings/sections/`、`useSettingsDraft.ts`、`useSettingsSave.ts`、`theme.ts` | 取消、保存失败、重开和切换主题 |
| 白板、数据库视图、附件、统计 | `renderer/features/` 下的 `canvas/`、`bases/`、`attachments/`、`statistics/` | 异常输入保留原文、只读预览、图表空状态 |
| 同步和外部工具 | `renderer/features/sync/`、`features/mcp/`、`platform/` | 编辑中的文件、冲突确认、库隔离、权限限制 |

## 依赖方向

- `renderer/main.tsx` 选择配置和主题，异步加载平台服务与 `App.tsx`。后者保留入口供构建使用。`app/AppShell.tsx` 组装工作台，`app/useWorkbench.ts` 依次组织会话状态、文档操作、导航和业务动作。增加功能时只向子模块传入需要的依赖。
- `renderer/features/` 按业务组织组件、状态和样式。功能模块不能反向导入 `renderer/app/`。跨功能协作由工作台组装，避免把整棵工作台对象传入通用组件。
- `renderer/ui/` 放选择框、确认框、弹层和分隔条等控件，不依赖业务模块或应用层。`renderer/lib/` 放下载、延迟加载和浏览器本地状态。
- `shared/` 放不依赖宿主和页面的契约、格式化、错误转换和文本算法。先检查已有方法。仅在单一功能使用的规则留在该功能目录。
- 通过 `platform/` 调用宿主。Node 协议样本在 `apps/desktop/tests/reference/`，仅供测试和对照脚本使用。禁止生产代码导入测试样本。
- `styles/index.css` 按原有层叠顺序引入基础样式和功能样式。`main.tsx` 随后加载控件和浅紫主题覆盖。调整顺序时同时检查深色、浅色及第三主题。

## 改动时应保持的行为

**保存和切换。** `useDocumentSave.run` 串行处理手动操作，临时锁定主编辑器和分屏，等候正在进行的自动保存，最后解锁并处理排队的关闭请求。后台保存要核对当前库、文档标识和文本。保存前检查输入法组合状态、冲突与手动确认标志，向宿主传递基线修订。遇到冲突要保留用户内容。

**任务写入。** `useTaskRecords` 通过请求序号忽略过期响应。`useTaskActions` 处理写入，`useTaskForm`、`useTaskFilters`、`useTaskDrag`、`useTaskTransfer` 和 `useTaskReminders` 分别负责表单、筛选、拖放、导入导出和提醒。修改后同时检查列表和源文件。任务锚点包含路径、修订和 UTF-16 偏移量。

**原生边界。** 仓库根目录下的 `crates/dotmorn-vault/src/tasks/` 负责 Markdown 任务解析与改写，`crates/dotmorn-sync/src/engine/` 分离比较、计划和执行，`apps/desktop/src-tauri/src/desktop/` 负责窗口、托盘、快捷键与启动。保留原有父模块入口和对外契约。

## 快速验证

从仓库根目录运行，完整要求见[贡献指南](../../CONTRIBUTING.md)。

```sh
node --test apps/desktop/tests/module-boundaries.test.ts
npm test
npm --prefix apps/desktop run build:web
cargo fmt --all -- --check
cargo test --release --locked --workspace --no-fail-fast
```

边界测试覆盖桌面 TypeScript 的相对路径引用，包括类型引用和字面量动态导入。同步循环检查以转译后的静态导入和再导出为准，排除移动入口、动态加载和 Worker 跨线程引用。新增路径别名或新的加载器时需要同步扩展检查。

Windows 构建包含前端资源的 release 可执行文件后，可运行 `node apps/desktop/scripts/native-modules.mjs target/release/dotmorn-one.exe`。该用例也已纳入 `npm run test:windows`。脚本通过隔离配置和临时库检查设置分类、白板读写、损坏文件保护与任务新建。
