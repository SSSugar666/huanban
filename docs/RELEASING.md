# 发布规范

## 平台

平台声明以 `release/platforms.json` 为准。发布目标仅包括 Windows x64、macOS Apple Silicon 与 macOS Intel。当前仅 Windows x64 可生成预览包；Mac 尚无完整桌面安装版。Windows ARM64 与 Linux 不纳入发布计划。不发布占位包，不将 EXE 改名或重新压缩为其他平台版本。

新增平台须实现原版发现、凭证保护、后台生命周期、窗口接入、安装与卸载，并完成对应系统验证。Apple Silicon 与 Intel Mac 分别记录结果；Windows 检查不能代替 macOS 验收。

## 文件

版本格式为 `0.6.0-preview.N`，Git 标签为 `v<版本>`，发布页标为 prerelease。

```text
Huanban-<版本>-windows-x64.exe
Huanban-<版本>-windows-x64.exe.sha256
release-manifest.json
```

清单记录源提交、平台、架构、字节数、SHA256 与签名状态。SHA256 不替代发行者签名；当前 Windows 包未签名。

在 Windows x64 完成测试和安装器构建后，准备发布资产：

```powershell
node tools/prepare-release.mjs --input dist/v0.6-standalone/CodexAccountMenu-Runtime-preview.exe --output dist/release
```

脚本读取版本和平台配置，检查 PE 文件头及 x64 架构，拒绝未实现平台。格式检查不代替原版兼容性验证。

## 发布检查

1. 版本号、安装器版本和变更记录一致，源码已推送至公开 `main`。
2. 安装包完整性、全新安装、重复安装、状态反馈和卸载边界检查通过。保留失败与复测记录。
3. 各平台分别记录真实头像、账号往返、任务保护、续期和启动生命周期结果；未完成项写入说明。
4. 资产只含本项目运行时、代码及许可，不含原版客户端、账号、会话、日志或个人配置。
5. 上传 EXE、校验文件和清单；从公开地址重新下载比对 SHA256。
6. README 平台表与发布页一致。发布成功不等于第二台干净电脑或全部日常场景验收通过。

macOS 分发还需 Developer ID 签名与 Apple 公证；正式分发前须具备开发者身份和真实设备。当前未提供自动更新、跨设备账号迁移或回退安装器。
