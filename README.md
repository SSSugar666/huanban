<p align="center"><img src="assets/huanban.png" width="144" alt="换班搭子" /></p>
<h1 align="center">换班</h1>
<p align="center">在 Codex 头像里，换个账号继续。</p>
<p align="center"><a href="https://github.com/SSSugar666/huanban/releases/tag/v0.6.0-preview.19">下载 Windows 预览版</a> · <a href="docs/INSTALL.md">使用说明</a> · <a href="https://github.com/SSSugar666/huanban/issues">反馈问题</a> · <a href="https://gitee.com/sssugar0310/codex-account-menu">Gitee</a></p>

换班是 Codex 桌面端的社区账号切换工具。在原有头像菜单中添加账号、手动切换，并查看 5 小时与每周额度。日常操作留在头像菜单里，安装器负责安装、状态检查和停用。

当前版本 **0.6.0-preview.19**，MIT 许可。依赖原版内部接口，处于预览阶段。

## 下载

| 平台 | 状态 | 安装包 |
| --- | --- | --- |
| Windows x64 | 预览版 | [EXE 与校验文件](https://github.com/SSSugar666/huanban/releases/tag/v0.6.0-preview.19) |
| macOS · Apple Silicon | 基础模块适配中 | [进度](docs/CROSS-PLATFORM.md)，暂无安装包 |
| macOS · Intel | 基础模块适配中 | [进度](docs/CROSS-PLATFORM.md)，暂无安装包 |
| Windows ARM64 / Linux | 尚未适配 | 暂无 |

当前验证对象为 Windows 商店包 `26.1120.6357.0`，引擎 `0.171.0-alpha.13.2`。原版在开始菜单中显示为 **ChatGPT**。其他版本须通过本机兼容性检查，不能据此视为完整兼容。详见[支持范围](docs/COMPATIBILITY.md)。

## 开始使用

1. 安装官方桌面应用，并完成原版登录。
2. 运行换班 EXE，等待安装完成，点击 **打开 ChatGPT**。首次接入可能需要正常重开一次。
3. 点击左下角头像，选择 **添加账号**，在浏览器完成官方登录。点击另一个账号即可切换；有运行任务时先中断旧任务。确认后，当前账号名称显示为绿色。

以后照常打开原版图标即可。桌面「换班」打开状态页，提供查看状态、打开原版和停用入口；重复点击会唤回已有状态页。额度缺失时显示横线，重置时间可悬停查看。

再次运行安装包可查看状态，或选择 **停用并退出**。**关闭窗口**只关闭状态页。卸载入口在 Windows「设置 → 应用 → 已安装的应用」中。详细步骤、文件位置和常见问题见[使用说明](docs/INSTALL.md)。

## 工作方式

安装器部署当前用户的后台助手和接入组件。后台助手观察原版启动，通过本机连接临时加载头像菜单；账号切换交给原生引擎处理。它是本地辅助程序，不是官方插件，也不是 Windows 系统服务。

原版程序文件与签名保持不变，模型请求仍由原版发送。新增账号凭证由 Windows 当前用户 DPAPI 加密保存在本机。手动切换会请求停止旧账号的运行任务，再释放连接并核实新身份；不再要求等待任务自然完成。启动时的自动恢复不会中断任务。

切换可能触发原版界面刷新；从原版图标启动时，接入也可能有等待或正常重开。第二台干净电脑、整机重启、长期续期和完整模型任务切换尚未全部验收。已完成与未完成的检查记录在[验证记录](docs/RUNTIME-VALIDATION.md)中。

## 开发

构建要求：Windows x64、Node 22.22+、.NET Framework 编译器。使用安装包无需安装开发工具。

```powershell
npm ci --ignore-scripts
npm test
powershell -ExecutionPolicy Bypass -File install/Build-Runtime-Package.ps1
```

[架构](docs/ARCHITECTURE.md) · [参与开发](CONTRIBUTING.md) · [发布规范](docs/RELEASING.md) · [版本记录](CHANGELOG.md) · [安全与隐私](SECURITY.md) · [第三方许可](THIRD_PARTY_NOTICES.md)

历史插件与原位修改资料保留供开发参考，不属于当前安装步骤。
