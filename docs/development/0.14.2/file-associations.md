# 桌面文件关联验收

适用于 Windows x64 和 Linux x64。以用户能从文件管理器打开原有白板为验收目标。[使用步骤](../../user-guide.md#文件关联)

## 复验范围

| 场景 | 操作 | 预期 |
| --- | --- | --- |
| 现有默认应用 | 预设另一应用打开白板，再安装或注册 | 只新增候选项。原有默认应用不变 |
| 指定白板 | 单独选择 `.canvas` 并重新检测 | 白板显示已设为默认，另外两项保持原状态 |
| 移动与修复 | 移动便携程序，或模拟图标、MIME 缺失 | 能检测异常并在新位置修复。仍在使用的其他实例受保护 |
| 撤销 | 先后用其他实例和当前实例尝试撤销 | 只能清理本实例资源。未修改文档和第三方注册 |
| 外部打开 | 冷启动、已有实例、同一文件重复打开、混合失效路径、中文及空格 | 正确定位笔记、白板和数据库视图。失效路径不阻塞队列 |
| 工作区边界 | 在当前笔记编辑期间打开另一文件，取消库外目录授权 | 当前修改受保护。取消后不切库 |
| 设置界面 | 切换主题，缩小窗口，重新检测 | 三类文件的状态与图标可读，无横向溢出 |

## 自动化入口

- 前端状态判断见 `apps/desktop/tests/file-associations.test.ts`。Windows 和 Linux 各自运行 `cargo test --release --lib associations`，覆盖操作白名单与各平台注册边界。
- 在 Windows 仓库根目录构建 NSIS 后运行 `tools/windows/check-setup.ps1` 做静态检查。使用 `node apps/desktop/scripts/native-association.mjs target/release/dotmorn-one.exe` 在临时配置和笔记库中验证启动与切换。Windows 注册写入测试使用私有注册表配置单元。
- Linux 在有图形会话、D-Bus 及正常 MIME 缓存的独立测试环境运行 `tools/linux/xdg.py` 和 `tools/linux/appimage-association.py`。使用临时 HOME 和 XDG 目录，分别验证 DEB 桌面入口、AppImage 用户注册、默认应用及 GIO 启动。

## 发版前人工复核

在独立 Windows 环境完成安装、覆盖升级、卸载并检查资源管理器图标和默认应用选择。Linux 在 GNOME 和 KDE 文件管理器核对实际显示。默认应用和图标缓存来自桌面环境，程序内状态检测不能代替这一步。
