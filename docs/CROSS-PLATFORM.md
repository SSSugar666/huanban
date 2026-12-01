# 跨平台适配

顺序：macOS Apple Silicon 与 Intel → Windows ARM64 → Linux。当前可安装发布版仍为 Windows x64；本文记录开发进度，不代表其他平台已可用。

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

## macOS 后续阶段

1. 核实原版包的发布者和可执行架构，验证原生账号协议；停止依赖 Windows 商店别名、WMI 和注册表。
2. 实现受进程身份约束的窗口启动、恢复、关闭及本机监听端口校验。
3. 接入原版 CLI 与头像菜单，验证真实账号添加、运行任务中断、往返切换和额度归属。
4. 完成状态界面、登录启动、升级和卸载，不修改原版签名或关闭系统保护。
5. 完成 Developer ID 签名、公证和两种架构的安装包验证，再开放下载。

Keychain 访问可能触发系统授权，辅助程序升级后的访问策略须随签名身份一起验收。Windows 账号文件不能直接迁移，Mac 初次使用需官方登录。当前尚无跨设备凭证同步。

## Windows ARM64

核对 ARM64 原版包、Node 运行时、原生辅助程序和进程检查边界；在真实 ARM64 系统完成任务切换、登录启动及卸载验证。通过前不发布 ARM64 安装包。

## Linux

先确认可用原版桌面客户端及接入接口，再实现系统凭证库、桌面启动和卸载。普通单元测试能在 Linux 运行，不代表 Linux 桌面版已实现。
