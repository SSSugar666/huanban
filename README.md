<p align="center">
  <img src="assets/huanban.png" width="132" alt="换班" />
</p>

<h1 align="center">换班 · Huanban</h1>
<p align="center">在 Codex 的头像菜单里，管理和切换账号。</p>
<p align="center">
  <a href="https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-windows-x64.exe"><strong>下载 Windows 安装包</strong></a> ·
  <a href="https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-macos-arm64.dmg"><strong>下载 Mac M 系列</strong></a> ·
  <a href="docs/INSTALL.md">使用指南</a> ·
  <a href="docs/CROSS-PLATFORM.md">平台适配</a> ·
  <a href="https://github.com/SSSugar666/huanban/issues">问题反馈</a>
</p>
<p align="center">
  <a href="https://github.com/SSSugar666/huanban/actions/workflows/ci.yml"><img src="https://github.com/SSSugar666/huanban/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-24292f.svg" alt="MIT License" /></a>
</p>

换班是 Codex 桌面端的社区账号管理工具。在原有头像菜单中添加账号、手动切换，查看各账号的 5 小时与每周额度。日常操作留在原版界面，桌面入口用于查看状态和启停功能。

> 当前版本 **0.6.0-preview.23**：提供 **Windows x64 预览版**与 **Mac M 系列实验预览版**。本项目非 OpenAI 官方产品，依赖原版内部接口。

## 下载安装

**[下载 Windows x64 安装包（EXE，约 38 MB）](https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-windows-x64.exe)**

[备用下载：Gitee](https://gitee.com/sssugar0310/codex-account-menu/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-windows-x64.exe) · [SHA256 校验文件](https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-windows-x64.exe.sha256) · [完整发布说明](https://github.com/SSSugar666/huanban/releases/tag/v0.6.0-preview.23)

| 系统与架构         | 支持状态 | 安装包                                                                                                                           |
| :----------------- | :------- | :------------------------------------------------------------------------------------------------------------------------------- |
| Windows x64        | 预览版   | [EXE 安装包](https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-windows-x64.exe) |
| macOS 14+ · M 系列 | 实验预览 | [DMG 安装包](https://github.com/SSSugar666/huanban/releases/download/v0.6.0-preview.23/Huanban-0.6.0-preview.23-macos-arm64.dmg) |
| macOS · Intel      | 暂不提供 | 当前核验的官方客户端仅含 ARM64                                                                                                   |

Mac 包已完成原生安装生命周期和隔离原版窗口接入验证，尚未完成真实账号的人工全流程验收。包采用临时签名，未取得 Developer ID 签名与 Apple 公证。详细进度见[跨平台适配](docs/CROSS-PLATFORM.md)，原版版本要求见[兼容性说明](docs/COMPATIBILITY.md)。

## 开始使用

1. **安装**：先安装官方桌面应用并完成登录，再运行换班安装包。
2. **接入**：Windows 安装完成或打开「换班」后自动检查连接；GPT 已打开也会处理，必要时由软件正常重开。Mac 在状态窗口点击打开原版。
3. **添加与切换**：点击「添加账号」完成官方浏览器登录，再点击目标账号。新身份确认后，账号名称显示为绿色。

手动切号会先中断旧账号运行中的任务，不要求等待其自然结束。自动启动恢复不会中断任务。右侧额度圆环显示剩余百分比，悬停可查看重置时间；横线表示数据缺失或暂不可用。

以后照常使用原版图标。Windows 双击桌面「换班」会自动检查并接入，同时显示状态；也可手动点击「打开 ChatGPT」重试。明确停用后不会自动启用。安装、更新、停用和卸载的完整步骤见[使用指南](docs/INSTALL.md)。

## 功能

| 功能       | 说明                                                             |
| :--------- | :--------------------------------------------------------------- |
| 头像内管理 | 在原版菜单添加和选择账号，不增加日常管理窗口                     |
| 额度显示   | 按账号显示 5 小时、每周剩余额度与重置时间                        |
| 本地凭证   | Windows 使用当前用户 DPAPI；Mac 使用 Keychain 密钥与 AES-256-GCM |
| 状态与开关 | 查看版本和后台状态，启用、停用或刷新状态                         |

## 使用边界

换班通过当前用户的后台助手和本机接入组件工作，不修改原版程序文件与签名，模型请求仍由原版发送。

切换可能触发原版界面刷新；冷启动可能等待或正常重开。当前仍是预览版，第二台干净电脑、整机重启、长期续期和完整真实任务切换尚未全部验收。具体证据见[验证记录](docs/RUNTIME-VALIDATION.md)，凭证及本机连接边界见[安全说明](SECURITY.md)。

## 开发与文档

Windows 构建需要 Node 22.22+ 和 .NET Framework 编译器；使用安装包无需开发环境。

```powershell
npm ci --ignore-scripts
npm test
powershell -ExecutionPolicy Bypass -File install/Build-Runtime-Package.ps1
```

| 文档                                 | 内容                             |
| :----------------------------------- | :------------------------------- |
| [使用指南](docs/INSTALL.md)          | 安装、切号、启停、卸载与常见问题 |
| [兼容性说明](docs/COMPATIBILITY.md)  | 已验证版本、支持范围与验收要求   |
| [跨平台适配](docs/CROSS-PLATFORM.md) | Mac 实现、验证范围与架构限制     |
| [架构说明](docs/ARCHITECTURE.md)     | 接入方式、账号事务与凭证生命周期 |
| [参与开发](CONTRIBUTING.md)          | 开发准备、检查与提交要求         |
| [发布规范](docs/RELEASING.md)        | 平台声明、版本包、校验与发布流程 |
| [版本记录](CHANGELOG.md)             | 已发布版本的变化                 |

## 反馈与许可

请在 [Issues](https://github.com/SSSugar666/huanban/issues) 提供原版版本、换班版本、复现步骤与错误码。不要上传账号文件、令牌或未经检查的原始日志。

本项目使用 [MIT 许可证](LICENSE)，第三方组件见[许可清单](THIRD_PARTY_NOTICES.md)。源码同步托管于 [GitHub](https://github.com/SSSugar666/huanban) 和 [Gitee](https://gitee.com/sssugar0310/codex-account-menu)。
