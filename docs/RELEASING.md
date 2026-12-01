# 发布规范

## 平台与版本

平台声明以 `release/platforms.json` 为准。Windows x64 提供预览 EXE，Mac M 系列提供实验预览 DMG。当前核验的官方 Mac 客户端仅含 ARM64，Intel 不提供可用安装包。Windows ARM64、Linux 不纳入发布计划。

版本格式为 `0.6.0-preview.N`，Git 标签为 `v<版本>`，GitHub 发布标为 prerelease。预览包不得说明为稳定版或完整开箱即用。

## 发布文件

```text
Huanban-<版本>-windows-x64.exe
Huanban-<版本>-windows-x64.exe.sha256
Huanban-<版本>-macos-arm64.dmg
Huanban-<版本>-macos-arm64.dmg.sha256
release-manifest.json
```

清单记录源提交、平台、架构、字节数、SHA256 与签名状态。Windows 包未签名；Mac 包采用临时签名，未取得 Developer ID 签名与 Apple 公证。SHA256 用于检查完整性，不替代发行者签名。

## 构建与验证

Windows CI 构建安装器后运行 `tools/prepare-release.mjs`，检查版本、PE 架构与文件摘要。Mac CI 构建原生应用，使用 `check-disk-image.sh` 校验并挂载 DMG，执行首次/重复安装、启停和卸载；`tools/prepare-macos-release.mjs` 检查应用签名、架构、许可和经过安装验证的映像摘要。

Mac 还须核验官方应用的 Apple 信任链、OpenAI Team ID、架构、原生协议及隔离窗口接入。真实账号、长期续期和日常启动等未完成项必须单独披露，不能用匿名 CI 检查代替。

## 发布步骤

1. 版本、安装器版本与变更记录一致，提交通过全部 CI。只发布该提交生成的资产。
2. 将验证过的同一提交同步到公开 `main`，创建对应版本标签；保留失败与复测记录。
3. 手动触发 `Publish preview` 工作流，填写通过验证的 CI run ID 和版本标签。工作流核对仓库、源提交、标签和成功状态，下载同一提交的 Windows 与 Mac ARM64 产物。
4. `tools/stage-publication.mjs` 验证两个平台的版本、源提交、字节数、文件格式与摘要，生成统一清单及五个发布资产。先上传至草稿，核对服务端摘要后发布。
5. 从公开下载地址重新下载并核对 SHA256，再将相同字节的五个文件同步到 Gitee。不得重新打包或修改校验文件换行。
6. 更新 README、使用指南、平台表和兼容性记录，保证下载链接与实际发布一致。

发布资产只含本项目代码、运行时及许可，不含官方客户端、账号、会话、日志或个人配置。

## 后续正式分发门槛

正式 Mac 分发需 Developer ID 签名、Apple 公证及真实设备验收。每个平台还需记录真实头像账号往返、额度归属、任务中断、续期、冷启动、系统重启与卸载结果。当前不提供自动更新、跨设备账号迁移或回退安装器。
