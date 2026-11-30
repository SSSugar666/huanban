# GitHub 开源方案核查与新的接入方向

日期：2026-11-30。约束：使用本机签名原版，不写入 WindowsApps；首次接入允许重开一次，日常头像切号不重启；不添加模型请求反代、不自动轮换账号。本文是源码研究与候选设计，不是新的可用插件声明。

2026-11-30 后续启动优化参考：[Hung2124/codex-multi-profile 的 watcher 源码](https://github.com/Hung2124/codex-multi-profile/blob/main/scripts/CodexAccountsWatcher.cs) 和 [架构说明](https://github.com/Hung2124/codex-multi-profile/blob/main/docs/architecture.md) 使用 HKCU Run 登录自启动、检测原版后加载控制桥。0.6 预览 4 独立实现这一模式，保留本项目 DPAPI、原生令牌协议和正常关闭机制，没有复制其 auth.json 交换或结束原生进程的切号实现；为自动接入增加进程出生时间、30 秒启动窗口、同进程只尝试一次，以及直接唤回已接入窗口。后台待命不等于无须首次正常重开。

## 值得组合的实现

| 项目 | 源码中存在的机制 | 可借鉴部分与限制 |
| --- | --- | --- |
| [Rice-dog/code-codex](https://github.com/Rice-dog/code-codex) | 通过商店包注册的执行别名启动原版，向该次启动传入 CODEX_CLI_PATH；本地 stdio 父进程转发原生协议，并提供带认证的账号控制入口；renderer 通过仅回环的调试连接挂载 UI | 优先核实其原版启动和 native primary transport；不安装它完整的文件树、外观市场或其他能力，不采用它的其他模型 relay 路径 |
| [ugarchance/codex-plus-plus](https://github.com/ugarchance/codex-plus-plus) | 原头像菜单的账号行、添加登录，以及通过 account/login/start 的 chatgptAuthTokens 切换原生引擎 | 参考头像交互和登录状态同步。其 Windows 安装器明确创建独立副本，不能照搬来满足原版要求 |
| [Syauqi-N/codex-acct](https://github.com/Syauqi-N/codex-acct) | 自建本地 WebSocket app-server，Codex TUI 通过 --remote 连接，切号调用运行中服务器的登录接口 | 可作为免重启原生协议的交叉参考；面向 Linux/macOS CLI，不是本机桌面头像插件，且续期有明确限制 |

以下名称不能直接当成满足约束的证据：[SU1199/codex-hot-swapper](https://github.com/SU1199/codex-hot-swapper) 使用本地模型 provider 反代；[seven332/codex-switch](https://github.com/seven332/codex-switch) 主要是受管 CLI/TUI 的本地协议代理；[ZOONGG/codex-swap-account](https://github.com/ZOONGG/codex-swap-account) 和 [Gaebabi/codex-switch](https://github.com/Gaebabi/codex-switch) 的账号切换说明仍要求重启桌面端。

## 新方向的关键源码

Code-Codex 本轮代码搜索定位到提交 `3413e92268cdb75f03f29a7575fa2c4c906238d6`。逐文件核查：

- [process_guard.rs](https://github.com/Rice-dog/code-codex/blob/3413e92268cdb75f03f29a7575fa2c4c906238d6/crates/launcher/src/process_guard.rs)：PACKAGE_ACTIVATION_SCRIPT 从原包 manifest 获取 ExecutionAlias，通过当前用户 Microsoft/WindowsApps 下的别名启动；UseShellExecute=false，只为子进程设置 CODEX_CLI_PATH 和启动配置。
- [startup_backend.rs](https://github.com/Rice-dog/code-codex/blob/3413e92268cdb75f03f29a7575fa2c4c906238d6/crates/launcher/src/accounts/startup_backend.rs)：启动本机官方 codex 引擎，转发 stdio，控制入口只有 status 与 primary-switch。native_server_overrides 仅设置 thread_unload_delay_secs=0，保留官方 provider/base URL/代理/压缩默认值。这条 native 路径不是把模型请求改发到自建 HTTP provider。
- [primary_transport.rs](https://github.com/Rice-dog/code-codex/blob/3413e92268cdb75f03f29a7575fa2c4c906238d6/crates/launcher/src/accounts/primary_transport.rs)：在同一个官方后端连接上发送 account/login/start 并通过 getAuthStatus 核实身份，关联自有请求 ID，承接外部令牌续期；不把未知结果自动重放。
- [app/endpoints.rs](https://github.com/Rice-dog/code-codex/blob/3413e92268cdb75f03f29a7575fa2c4c906238d6/crates/launcher/src/app/endpoints.rs)：renderer 调试监听仅请求 127.0.0.1，并核实监听进程。采用它的设计不等于可以省略本机绑定与进程归属检查。

Rice-dog/code-codex 与 Codex++ 的 LICENSE 均为 MIT；若后续直接复用代码，需要保留各自版权及许可证。本轮只研究设计，没有把上述代码整段复制进运行时。

## 本机只读核查

- 原包 manifest 的主程序注册执行别名为 chatgpt-desktop.exe，对应用户别名文件存在。
- 原始 ASAR 的多个主进程模块含 CODEX_CLI_PATH、override 和 app-server 映射逻辑。
- ASAR 哈希仍为 c524092e7df40f372081771fe2afe1b2fdf4920c6df014c5432b4517a5330ba0，没有修改原版。
- 证据存于 .build/interface-research/github-runtime-route.json。

这些只证明有可研究的启动与引擎入口，不证明本机商店包接受调试启动、环境传递成功或头像可挂载。新路线还没有在真实原版窗口运行。上游脚本也不能一概视为验收：所读 primary transport 已报告 capability 2，而同一仓库某合成测试仍断言 capability 1，说明仍需核对版本并独立实测。

## 组合后的候选流程

一次性用户目录接入程序负责保留原快捷方式并设置原版启动入口，不复制客户端、不写入受保护程序目录。它从注册别名启动签名原版，给该次进程提供本地控制桥。模型请求继续由原生引擎发往原配置的服务。

运行时只挂载本项目已有的头像菜单，复用 DPAPI 保险库、官方浏览器添加账号、任务状态检查、身份核实和插件启停闸门。停用时先撤掉入口、拒绝新账号操作；已经提交的切换与当前身份所需续期正确收尾。卸载本地接入组件时恢复对应快捷方式。

必须先验证一次原版冷启动：可执行文件路径与签名、包身份、环境覆盖、监听回环范围、原生引擎 PID 与 renderer 主 frame 归属；随后验证头像挂载。真实双账号与续期验证通过前不发布可用声明。若原版拒绝必要启动参数，停止此路线，不修改权限、fuse 或系统防护。

这个方案仍有一次本地接入依赖，不是普通插件 ZIP 上传后会自行获得修改原生头像的官方扩展。
