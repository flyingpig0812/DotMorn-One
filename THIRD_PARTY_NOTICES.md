# 第三方组件声明

DotTask 自有代码的许可见 [LICENSE](LICENSE)。各组件保留各自的版权和许可。项目图标源文件位于 [dottask.svg](apps/desktop/public/dottask.svg)，界面图标使用 lucide-react。

## Windows x64 构建记录

[依赖声明](docs/licenses/THIRD-PARTY-NOTICES.txt)按 Windows x64 安装结果生成，可能包含未打入程序的依赖。运行 `npm run release:inventory` 可核对依赖、许可和平台可选项。

程序目录中 LICENSE-DotTask.txt 对应本项目，LICENSE 和 LICENSES.chromium.html 分别随 Electron 与 Chromium 分发。THIRD-PARTY-NOTICES.txt 包含找到的许可文本与对应版本链接。

## 分发前待复核

以下依赖包的根目录未找到独立许可文件。表中标识取自依赖锁文件。发布二进制前，应逐项复核实际分发内容、上游源码与所需声明，并检查平台运行时及 NSIS 启动器。

| 组件 | 版本 | 锁文件许可 |
| --- | --- | --- |
| [@aws-sdk/credential-provider-http](https://www.npmjs.com/package/@aws-sdk/credential-provider-http/v/3.973.2) | 3.973.2 | Apache-2.0 |
| [@aws-sdk/credential-provider-login](https://www.npmjs.com/package/@aws-sdk/credential-provider-login/v/3.973.2) | 3.973.2 | Apache-2.0 |
| [@aws-sdk/nested-clients](https://www.npmjs.com/package/@aws-sdk/nested-clients/v/3.998.10) | 3.998.10 | Apache-2.0 |
| [@napi-rs/canvas-win32-x64-msvc](https://www.npmjs.com/package/@napi-rs/canvas-win32-x64-msvc/v/0.1.100) | 0.1.100 | MIT |
| [@nodable/entities](https://www.npmjs.com/package/@nodable/entities/v/3.1.0) | 3.1.0 | MIT |
| [railroad-diagrams](https://www.npmjs.com/package/railroad-diagrams/v/1.0.0) | 1.0.0 | CC0-1.0 |
