# 参与 DotMorn One

请先阅读[工程结构](docs/architecture.md)。每个改动围绕一个可复现的问题或一个独立功能，注明影响的平台和验证范围。

## 桌面模块约定

请按[桌面模块开发指南](docs/architecture/desktop-modules.md)选择代码位置。新增模块时可先运行 `node --test apps/desktop/tests/module-boundaries.test.ts` 检查依赖方向和同步循环，完整的 `npm test` 已包含这项检查。提交前用 `npx --yes prettier@3.6.2 --check "apps/desktop/src/renderer/**/*.{ts,tsx}"` 和 `cargo fmt --all -- --check` 核对格式。

## 本地开发

1. 准备 Node.js 24、npm、Git、稳定版 Rust 和本机 Tauri 编译依赖，在仓库根目录运行 `npm run bootstrap`。日常开发用 `npm run dev`。仅使用临时笔记库。Windows 和 Linux x64 的验证说明见[验收记录](docs/development/0.14.0/ACCEPTANCE.md)。
2. 用示例库或临时目录复现。涉及同步时使用本地模拟服务或专用测试库，保留两端的原始样本。
3. 修改共享算法时补充边界测试。改动存储格式时检查旧文件读取、保存后重开、外部修改和冲突处理。界面改动请检查深浅主题与不同窗口宽度。
4. 在根目录运行 `npm test`、`npm run test:native` 和 `npm run build`。涉及窗口、文件读写或 IPC 时在 Windows 上再运行 `npm run test:desktop`。完整窗口、同步及协议测试用 `npm run test:windows`。请在可交互的测试桌面运行，该套件会短暂注册全局快捷键。剪贴板操作使用隔离测试数据。其他平台见[验收记录](docs/migration/acceptance.md)和[本地复验](docs/migration/README.md)。
5. 提交合并请求时附上复现步骤、验证结果和未覆盖的平台。截图只使用虚构内容。

请保留锁文件。不要提交签名材料、服务凭据、真实笔记、用户目录、构建产物或安装依赖。第三方代码和素材需列明来源及许可。安全问题按[安全反馈](SECURITY.md)处理。
