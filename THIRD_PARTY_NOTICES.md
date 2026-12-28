# 第三方组件声明

DotMorn One 自有代码的许可见 [LICENSE](LICENSE)。各组件保留各自的版权和许可。项目图标源文件位于 [dotmorn-one.svg](apps/desktop/public/dotmorn-one.svg)，界面图标使用 lucide-react。

## Tauri 桌面版

`apps/desktop/scripts/native-notices.mjs` 依据目标平台解析 Cargo 锁定的运行时依赖，汇总对应许可并去重。桌面端包含宿主和独立 MCP 服务，移动端按架构分别准备。构建入口 `apps/desktop/scripts/tauri.mjs` 负责传递清单，应用的关于页面或移动端设置可查阅声明。正式分发前还应核对平台打包器额外携带的运行库、媒体框架和第三方二进制。

## 历史记录 · 旧版 Electron Windows x64

[依赖声明](docs/licenses/THIRD-PARTY-NOTICES.txt)按 Windows x64 安装结果生成，可能包含未打入程序的依赖。运行 `npm run release:inventory` 可核对依赖、许可和平台可选项。

程序目录中 LICENSE-DotMorn-One.txt 对应本项目，LICENSE 和 LICENSES.chromium.html 分别随 Electron 与 Chromium 分发。THIRD-PARTY-NOTICES.txt 包含找到的许可文本与对应版本链接。

## 补充许可来源

下表六个 npm 包未单独附带许可文件。按版本从[上游记录](docs/licenses/license-overrides.json)收集原文，随所有 Windows 构建分发。AWS SDK v3.1196.0 对应三个包版本，仓库中的 codegen/NOTICE 属于生成工具。Canvas 平台包及 railroad-diagrams 作为可选或间接依赖一并保留声明。NSIS 的 COPYING 已合入清单，MCP 携带 Node-LICENSE.txt。

依赖变更后，在 Windows x64 的 apps/desktop 目录运行 `node scripts/check-licenses.mjs --update`，人工核对差异后提交。CI 对缺少文本、补充文本摘要不匹配及未更新的清单报错。该检查不替代人工许可审查。

| 组件 | 版本 | 锁文件许可 |
| --- | --- | --- |
| [@aws-sdk/credential-provider-http](https://www.npmjs.com/package/@aws-sdk/credential-provider-http/v/3.973.2) | 3.973.2 | Apache-2.0 |
| [@aws-sdk/credential-provider-login](https://www.npmjs.com/package/@aws-sdk/credential-provider-login/v/3.973.2) | 3.973.2 | Apache-2.0 |
| [@aws-sdk/nested-clients](https://www.npmjs.com/package/@aws-sdk/nested-clients/v/3.998.10) | 3.998.10 | Apache-2.0 |
| [@napi-rs/canvas-win32-x64-msvc](https://www.npmjs.com/package/@napi-rs/canvas-win32-x64-msvc/v/0.1.100) | 0.1.100 | MIT |
| [@nodable/entities](https://www.npmjs.com/package/@nodable/entities/v/3.1.0) | 3.1.0 | MIT |
| [railroad-diagrams](https://www.npmjs.com/package/railroad-diagrams/v/1.0.0) | 1.0.0 | CC0-1.0 |
