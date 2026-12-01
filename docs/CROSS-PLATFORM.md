# 跨平台适配

## 支持范围

项目集中支持 Windows x64 和 Mac。Windows ARM64、Linux 不纳入开发计划。

| 平台 | 已完成验证 | 交付状态 |
| --- | --- | --- |
| Windows x64 | 本机原版接入、账号切换、安装与卸载 | 已发布预览版 |
| Mac M 系列（ARM64） | 原生应用、DMG 安装生命周期、官方引擎协议及隔离窗口接入 | 隔离原版接入通过，实验预览包准备发布 |
| Mac Intel（x64） | 换班自身的构建、窗口和安装生命周期 | 当前核验的官方包仅含 ARM64，不能视为支持原版切号 |

## Mac 实现

| 模块 | 实现方式 |
| --- | --- |
| 原版发现 | 识别应用包，校验 Apple 信任链、OpenAI Team ID、应用标识及处理器架构 |
| 原版接入 | 独立 CLI 适配器与本机渲染桥接，保留官方应用文件和签名 |
| 凭证保护 | 当前用户 Keychain 保存密钥，AES-256-GCM 加密账号文件 |
| 进程校验 | 校验同用户、可执行路径、PID、创建时间和本机监听地址 |
| 安装与更新 | 安装到 `~/Applications/Huanban.app`，提供原生状态窗口 |
| 登录启动 | 当前用户 LaunchAgent；重复安装时等待旧登记释放，确认后台进程已运行 |
| 停用与卸载 | 停止本项目后台、移除本项目启动项；保留账号数据和原版应用 |

数据目录为 `~/Library/Application Support/Huanban`，账号文件为 `Original/accounts.sealed`。Windows DPAPI 文件不能直接迁移到 Mac，首次使用需要通过官方页面登录。当前没有跨设备凭证同步。

## 验收与发布

Mac CI 分别检查 ARM64 与 Intel 构建、原生 Keychain、PID 与监听端口约束、磁盘映像、首次及重复安装、启停和卸载。原版账号协议使用隔离目录与合成身份检查；窗口接入使用全新的隔离配置，不读取真实账号。

CI 通过不等于真实账号的完整使用验收。发布前仍需明确记录账号添加、额度读取、带任务切换及系统登录项授权的实际验证情况。

开发构建使用临时签名，尚未获得 Developer ID 签名和 Apple 公证。它不具备正式分发版的系统信任状态，不应说明为免授权、零提示或已完成开箱即用验收。

## 开发命令

在 Mac 上运行：

```sh
npm ci --ignore-scripts
bash install/macos/build-app.sh
HUANBAN_MAC_KEYCHAIN_TESTS=1 npm test
node tools/platform-doctor.mjs
```

构建输出位于 `dist/macos-arm64` 或 `dist/macos-x86_64`，包含应用、开发用 DMG、ZIP 和校验文件。开发产物与公开发布包分别管理；未通过原版接入验收的架构不开放为可用版本。
