# 跨平台适配

适配范围为 Windows x64、macOS Apple Silicon（M 系列，ARM64）和 macOS Intel（x64）。优先完成 Mac M 系列，再补齐 Intel 验证。Windows ARM64 与 Linux 不纳入适配计划。

当前可安装发布版仍为 Windows x64；本文记录开发进度，不代表 Mac 已可用。

## macOS 第一阶段

已加入源码：

- 标准数据目录 `~/Library/Application Support/Huanban`，Mac 账号文件为 `accounts.sealed`，不误读 Windows DPAPI 文件。
- Swift 原生凭证辅助程序：密钥保存在当前用户 Keychain，账号文件使用 AES-256-GCM 加密；检查密文篡改和随机 nonce。
- 官方登录 URL 校验及无 shell 的浏览器打开方式。
- 只读应用发现与诊断：读取应用包信息、检查资源和签名。签名检查成功不等于发布者已确认，更不等于桌面接入可用。
- Apple Silicon、Intel 独立 CI 作业，编译 Swift 辅助程序，在隔离测试 Keychain 中执行验证并运行 Node 测试。

开发命令：

```sh
bash install/macos/build-core.sh
HUANBAN_MAC_KEYCHAIN_TESTS=1 npm test
node tools/platform-doctor.mjs
```

构建产物只有基础辅助程序，不是完整 Mac 应用，不会发布成 DMG 冒充安装版。

## macOS 桌面开发进度

源码已加入原生状态窗口、CLI 适配器、同用户进程身份与监听端口校验、启动互斥锁，以及当前用户安装、登录启动、停用和卸载流程。CI 正在检查两种架构的应用构建、窗口渲染与安装生命周期。

这些模块尚未通过完整原版接入验收。官方 Mac 应用的引擎路径与 Windows 不同，正在核实包结构和账号协议；发现模块仍禁止将未经确认的应用提升为可接入状态。开发用应用包采用临时签名，尚无 Developer ID 签名与公证，不能视为开箱即用发布版。

## 发布前剩余工作

1. 核实原版包的发布者和可执行架构，验证原生账号协议；停止依赖 Windows 商店别名、WMI 和注册表。
2. 实现受进程身份约束的窗口启动、恢复、关闭及本机监听端口校验。
3. 接入原版 CLI 与头像菜单，验证真实账号添加、运行任务中断、往返切换和额度归属。
4. 完成状态界面、登录启动、升级和卸载，不修改原版签名或关闭系统保护。
5. 完成 Developer ID 签名、公证和两种架构的安装包验证，再开放下载。

Keychain 访问可能触发系统授权，辅助程序升级后的访问策略须随签名身份一起验收。Windows 账号文件不能直接迁移，Mac 初次使用需官方登录。当前尚无跨设备凭证同步。
