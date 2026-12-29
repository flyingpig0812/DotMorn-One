# 桌面端显示语言

语言包与 Windows、Linux 客户端一起构建。切换语言不需要联网。用户操作见[桌面使用手册](../user-guide.md#显示语言)。

## 语言选择和保存

| 情况 | 显示结果 |
| --- | --- |
| 已手动选择语言 | 使用简体中文、繁體中文或 English，优先于系统设置 |
| 旧配置中已有 `pre-0.36` 标记且没有有效的语言选择 | 首次升级保持简体中文 |
| 全新配置 | 默认跟随系统 |
| 系统语言为中文 | 优先按 Hans / Hant 脚本识别。没有脚本时，台湾、香港和澳门使用繁体，其余使用简体 |
| 其他系统语言 | 使用英文 |
| 所选语言资源加载失败 | 首次启动回退到简体中文。预览失败会恢复原选择 |

在设置中选择语言时，工作台就地更新。保存后语言选择写入当前配置的 `displayLanguage`，使用现有的 `mynode.ui.v2.` 前缀。关闭或取消设置会撤销预览。系统语言变化只对“跟随系统”生效。切换笔记库不会改变语言。

语言偏好保存在设备上。笔记、白板、文件及目录名称、任务、用户项目、代码语言和同步记录保持原值。历史数据中作为协议的筛选值仍然保留。工具栏与侧栏使用固定标识，读取历史偏好时会识别旧中文名称。修改显示语言不需要修改 SQLite 表，也不会触发索引重建。

## 添加或更新文案

1. 在 [语言包目录](../../apps/desktop/src/i18n/locales) 下同步维护 `zh-CN`、`zh-TW`、`en-US` 三套 JSON。新模块还需在三个 `index.ts` 注册。英文单复数使用相同的基础键和 `_one`、`_other` 后缀。
2. 对直接显示的文字使用 `tr('settings.displayLanguage')`。对含变量的完整句子使用 `tr('common.items', { count })` 一类调用。禁止拼接可翻译的文件名或将用户输入作为翻译键。
3. `uiLabel` 用于内置的选项或命令名称。已有服务的消息通过 `uiMessage` 整句匹配，`service.json` 中的 `{{v0}}` 等位置保留原始变量。无法匹配的错误保留原文，以便诊断。来自操作系统、第三方服务和 Git 的文本可能依然使用来源语言。
4. 需要 Rust 使用的系统提示放在 `native.json`。应用将解析后的语言发给原生端，菜单命令和通知操作标识保持固定。由系统提供的文件对话框按钮和 Windows 系统设置仍跟随系统语言。
5. 语言名使用各自语言显示，方便切回。组件状态、菜单动作、CSS 选择器和 React 键均应使用稳定标识。日期、月份和星期只在显示时格式化。写入 Markdown 的日期仍遵守原有格式。

## 回归检查

从仓库根目录运行以下命令。

```sh
npm --prefix apps/desktop run check:i18n
npm test
npm run build:native
```

`npm test` 会先检查模块、键名、变量、未翻译的英文条目和直接写入 JSX 的中文界面文字。该检查无法判断语义准确性或所有运行时字符串，还需进行真实界面验证。

Windows 在隔离的 WebView2 配置中验证桌面语言切换、工具栏标签、取消、旧偏好、编辑器撤销重做、主题及重启。

```powershell
node apps/desktop/scripts/native-i18n.mjs target/release/dotmorn-one.exe
```

Linux 在安装了 WebKitWebDriver、D-Bus 和 Xvfb 的测试环境中运行。

```sh
xvfb-run -a -s "-screen 0 1512x982x24" dbus-run-session -- python3 tools/linux/i18n.py target/release/dotmorn-one
```

两个脚本都创建临时配置和测试笔记库。仅在指定隔离配置 `DOTMORN_PROFILE` 时，自动化测试可用 `DOTMORN_TEST_LOCALE` 模拟系统语言。该参数不覆盖用户已保存的固定语言。
