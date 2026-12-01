# 安装与使用

## 安装

从 [GitHub Releases](https://github.com/SSSugar666/huanban/releases) 或 [Gitee Releases](https://gitee.com/sssugar0310/codex-account-menu/releases) 下载 Windows x64 EXE。旁边的 `.sha256` 文件用于核对下载完整性。

运行 EXE 后等待完成，再点击「打开 ChatGPT」。安装器内含运行时，无需 Node、插件 ZIP 或终端命令。首次接入可能请求正常重开原版；原版拒绝退出时会停止接入。

安装后桌面入口为「换班」。同版本再次运行安装包会显示状态，不重复安装或自动打开原版。

## 添加与切换

点击原版左下角头像，选择「添加账号」，在浏览器完成官方登录。添加过程保留当前账号。任务空闲时点击另一账号；原生身份确认后，当前账号名称变绿。

右侧圆环表示 5 小时和每周剩余百分比，悬停查看重置时间。横线表示缺少该额度窗口或读取暂不可用，不表示剩余零额度。

## 日常启动

照常打开开始菜单中的 ChatGPT 图标。安装器登记当前用户登录启动项，后台助手在发现原版新窗口时尝试接入。它不会在登录 Windows 时主动打开原版。

启动项被系统禁用时，可使用桌面「换班」入口。安装状态、后台存在和头像菜单已接入是不同状态，菜单是否出现请以原版头像为准。

## 关闭、停用与卸载

| 操作 | 效果 |
| --- | --- |
| 关闭窗口 | 只关闭状态页，保留当前开关状态 |
| 停用并退出 | 关闭账号操作、移除登录启动项，等待助手退出；保留原版窗口和加密账号 |
| 启用换班 | 恢复功能、登录启动项和助手，无需重装 |
| Windows 设置中卸载 | 尝试正常关闭受管原版，移除本工具组件及所属快捷方式，保留加密账号与诊断记录 |

已加载的协议组件随原版正常退出而释放。停用助手不等于强行卸载进程内全部组件。卸载不等于撤销服务端登录授权。

## 文件位置

| 内容 | 当前用户路径 |
| --- | --- |
| 组件 | `%LOCALAPPDATA%\Programs\CodexAccountMenuRuntime\<版本>` |
| 开关 | `%LOCALAPPDATA%\CodexAccountMenu\integration.json` |
| 加密账号 | `%LOCALAPPDATA%\CodexAccountMenu\Original\accounts.dpapi` |
| 安装结果 | `%LOCALAPPDATA%\CodexAccountMenu\runtime-setup-result.json` |
| 启动结果 | `%LOCALAPPDATA%\CodexAccountMenu\runtime-launch-result.json` |
| 会话诊断 | `%LOCALAPPDATA%\CodexAccountMenu\RuntimeSessions` |

内部路径保留早期名称，升级不迁移账号目录。DPAPI 文件不能直接复制到另一用户或 Mac 使用。

## 常见问题

**双击没有出现账号菜单。** 安装包打开的是状态页；账号操作在原版头像内。查看版本、开关和后台，必要时选择「打开 ChatGPT」。原版仍在结束旧进程时请稍候，不要连续创建新窗口。

**先显示原版菜单。** 原版先启动，后台随后接入。当前方案不能在原版启动前拦截，不承诺零闪现。

**切换后界面加载。** 原版账号通知可能重建会话缓存。切号不结束客户端进程，但不保证界面零刷新。

**原版更新后无法使用。** 内部协议可能变化。兼容检查失败时停止接入；反馈时提供原版版本、换班版本和错误码，勿上传原始会话、账号文件或令牌。

**Mac 能安装吗？** 当前没有 macOS 包，详见[支持范围](COMPATIBILITY.md)。
