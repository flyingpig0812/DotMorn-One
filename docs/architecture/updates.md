# 桌面更新协议 v2

入口为 [发布工作流](../../.github/workflows/release.yml)、[清单生成器](../../apps/desktop/scripts/generate-update-manifest.mjs)、[Rust 验证器](../../crates/dotmorn-update/src/verify.rs) 和 [设置页](../../apps/desktop/src/renderer/features/update/UpdateDialog.tsx)。

## 文件与字段

每次发布汇总 Windows 和 Linux 的构建产物。生成器先检查五个包并逐个计算摘要，生成 `dotmorn-one.json`，用 Ed25519 对原始 UTF-8 字节签名，输出 64 字节的 `dotmorn-one.json.sig`。客户端不对 JSON 重新序列化后验签。构建客户端只需要公钥，私钥仅供独立签名步骤使用。

| 字段 | 规则 |
| --- | --- |
| `schemaVersion` | 整数 2 |
| `product` / `runtime` | `DotMorn One` / `tauri` |
| `version` / `channel` | 去掉 v 前缀的版本号。正式版为 stable，预发布版本为 preview |
| `minSupportedVersion` | 自动升级的最低起点，本次为 0.14.0。低于此版本时停止自动升级 |
| `date` / `notes` | UTC 时间、发布说明。清单总长度不超过 256 KiB |
| `platforms.windows-x64.assets` | `setup`、`portable`、`zip` |
| `platforms.linux-x64.assets` | `deb`、`appimage` |
| 单个安装包 | `type`、`name`、`size`（字节）、`sha256`（64 位十六进制）。名称必须和本机类型推导的名称完全一致 |

客户端在 GitHub 最近 50 条发布记录中选择带统一清单的版本，排除草稿和 v0.14.1 之前的旧格式。稳定通道跳过预发布版本。签名验证通过后，按安装类型查找唯一条目。校验失败即停止，不能回退到无签名包。Linux 仅校验并显示文件位置，安装由用户完成。

## 过渡与回归

- v0.14.0 的 Windows 客户端仍查找 `dotmorn-one-tauri.json`，Linux 查找 `dotmorn-one-tauri-linux.json`。仅在发布 v0.14.1 时额外生成这两份清单和各自的签名。它们引用与统一清单相同的应用包。请保留 v0.14.1 Release。
- 旧版升级完成时，v0.14.1 允许核对来自 v0.14.0 的旧格式本地签名记录。此兼容分支仅确认已完成的升级。网络更新和新的安装请求必须通过 v2 验证。若过渡版本已超出客户端的发布列表范围，需手动下载。
- v0.13.x 及更早的 Electron 客户端使用不同安装协议。统一清单没有旧版要求的顶层平台与安装包列表，无法触发旧版自动覆盖安装。请按[迁移说明](../releases/v0.14.1.md)手动下载。
- 从仓库根目录运行 `node --test apps/desktop/tests/update-protocol.test.ts` 和 `cargo test --locked -p dotmorn-update`。测试覆盖过渡版本、后续版本、预发布、签名和篡改拦截。Windows 完成打包后可在隔离桌面运行 `npm run test:upgrade`。对于 v0.14.1 的完整 Git 工作区，可使用 `node apps/desktop/scripts/native-upgrade.mjs --from-0140` 加载 v0.14.0 的更新器源码，用临时密钥演练单文件和 ZIP 的交接。
