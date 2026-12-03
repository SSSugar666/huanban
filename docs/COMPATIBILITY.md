# 支持范围与开箱即用标准

本文定义产品交付要求，不代表下列未完成能力已经实现。

## 当前可交付范围

| 环境                                   | 当前状态                                                                      | 安装包     |
| -------------------------------------- | ----------------------------------------------------------------------------- | ---------- |
| Windows x64，官方商店包 26.1120.6357.0 | 预览版；有本机验证，尚未完成第二台干净电脑和全部日常启动验收                  | EXE        |
| 其他 Windows 应用版本                  | 启动时进行协议检查；检查通过仍不等同于头像菜单、生命周期均已兼容              | 未独立认证 |
| macOS 14+ Apple Silicon                | 实验预览；macOS 15、26 CI 通过安装生命周期、官方引擎及隔离原版窗口接入        | ARM64 DMG  |
| macOS Intel                            | 换班自身原生模块通过 CI；当前核验的官方客户端仅含 ARM64，无法验证原版账号接入 | 不提供     |

支持计划限定为 Windows x64 与 Mac 双架构，Windows ARM64、Linux 不纳入适配。

Windows EXE 与 Mac DMG 独立构建。Mac 已实现启动器、当前用户自启动、原版窗口接入和安装/卸载；真实账号人工全流程、整机重启及长期续期仍待验收。包采用临时签名，未取得 Developer ID 签名和 Apple 公证。

### preview.23 验证记录

- 源提交：`a0ec3c385e3c9fde61113ac4f1466f753833f439`。
- [CI：8 项全部通过](https://github.com/SSSugar666/huanban/actions/runs/47078151889)。Windows x64 与 Mac ARM64 安装包来自同一提交；Intel 仅验证自身组件，不提供安装包。
- Windows 新增打开换班后自动接入、统一按钮连接流程、失效会话恢复、真实菜单后台连接确认，以及正常重开拒绝后的反馈与重试检查。本机 105 项通过、8 项按平台或显式原生测试配置跳过。
- 隔离官方 Windows 客户端的账号菜单与后台连接通过；正常重开不会强制结束拒绝退出的原版。此记录不替代真实账号全流程和长期使用验收。

### preview.21 验证记录

- 源提交：`ef6199194484b50821d61c7ffd8310c54896a83d`。
- [CI：8 项全部通过](https://github.com/SSSugar666/huanban/actions/runs/46636253767)。Mac ARM64 分别在 macOS 15 与 26 验证；Intel 检查自身模块，原版接入因官方包架构不匹配明确跳过。
- Mac 官方包：`26.1120.50957`；原生引擎：`0.171.0-alpha.13.2`。检查 Apple 信任链、OpenAI Team ID、应用标识、架构及原生协议。
- DMG 经原生校验、只读挂载、首次/重复安装、启用/停用、卸载验证；发布文件的 SHA256 与通过安装验证的同一份映像绑定。
- 原版窗口在隔离配置中确认原生连接、渲染桥接和公开账号列表，没有使用真实账号。真实账号完整切换尚未人工验证。

## 统一使用体验

目标为每个平台各一个安装包：Windows EXE、macOS 签名并公证的安装包。用户不需要安装 Node、执行终端命令或让 AI 二次安装。

1. 安装前自动识别官方客户端、处理器架构和已验证版本；未兼容时明确停止。
2. 安装后照常使用原版图标。界面只在原有头像菜单显示账号、添加入口和两个额度圆圈。
3. 切换时保留账号顺序、焦点和菜单，核实身份后才将名字变绿。额度来自实际账号，缺失时显示横线。
4. 系统首次许可必须按平台要求正常呈现，不以关闭安全机制、破解签名或隐瞒授权换取少点一次。
5. 更新只更新本项目组件；升级失败可恢复上一已验证版本。自动更新与回退目前是交付目标，尚未实现。
6. 卸载后停止自启动、账号操作和菜单接入；保留或清理账号信息的行为须明确告知。已经加载到原版进程中的组件可能需要正常重开后才消失。

如果原版缺乏可用接入点，不能承诺从原图标启动时零等待、零重开。必须先验证原版限制，再决定能否达到上述体验；不能靠隐藏错误或展示缓存身份伪装成功。

## macOS 必须完成的工作

- 在实际 Mac 上验证官方应用版本、CPU 架构、原生账号协议和菜单接入。Windows 上的测试不能代替这些验证。
- 使用 macOS 的凭证保护机制和应用生命周期能力；不移植 Windows DPAPI、注册表或 EXE helper。
- 发布使用 Developer ID 签名和 Apple 公证的安装包，符合默认 Gatekeeper 检查，不要求关闭 SIP、Gatekeeper 或重签原版应用。
- 检查官方应用保护机制是否允许本方案工作；若不允许，停止宣称原版头像菜单兼容。
- 新电脑通过官方登录重新添加账号。当前 Windows DPAPI 保险库不支持直接复制到 Mac；尚无跨设备账号同步或迁移功能。

Apple 分发要求：[Developer ID](https://developer.apple.com/developer-id/)、[Notarizing macOS software](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)。这些分发机制本身不保证第三方原版菜单可扩展。

## 发布门槛

每个宣称支持的平台/架构必须在真实系统和全新用户环境执行以下验收，并记录应用版本、安装包版本及结果：

- 全新安装，无开发环境；原图标冷启动、托盘退出、连续重开、注销/整机重启后再开；重复安装和正常卸载。
- 真实原版头像中出现全部账号；两账号 A→B→A，核实原生身份及额度归属；不只检查后台列表。
- 手动切换可中断运行中的旧任务，不要求等其自然完成；自动恢复不打断任务。停止未确认、认证失效、离线和额度读取失败均有可恢复状态。
- 第一轮启动无未处理的 JavaScript 弹窗；失败不能被记录为安装接入成功。
- 不强杀用户任务，不修改原版二进制/签名，不上传账号令牌，不增加模型反代。
- 实测记录从点击到反馈、到身份确认、到菜单显示的耗时，并披露界面刷新。秒切必须有端到端证据。

单元测试、匿名原版启动或独立后端切换均是必要证据的一部分，不能单独作为“开箱即用”“全平台支持”或稳定版发布的依据。

---

以下保留既有版本的验证记录；历史实现不代表当前安装方式。

# Compatibility and acceptance

## 0.6 standalone Windows package

Target: Windows x64, official Microsoft Store Codex with its registered execution alias enabled. Package discovery and protocol checks run on the user's own machine; no developer username, personal cloud plugin, system Node or existing development checkout is required.

Measured package 26.1120.6357.0 / engine 0.171.0-alpha.13.2 passed clean-Home native protocol probing and inspection of its own generated schemas. A single EXE passed a fresh extraction/install/repeat/tamper check with runtimeReused=false and personalPluginRequired=false. A separate original-app anonymous probe had no personal account plugin, loaded the local-gated menu API and enforced local disable/re-enable.

Two real credential sources also completed original → saved → original in one isolated native backend, with principal verification and successful quota reads at each step. Both entries remained in the test store. The user's running GUI was not switched and no model tasks were sent. This does not validate the GUI's own complete account lifecycle, inference after switching or long-lived refresh.

The uninstall worker passed against an isolated disposable component tree while retaining the opaque account data file. It was not used to uninstall the user's active app. A second physical clean Windows machine, future package versions and non-Store Windows distributions have not been verified. Mac preview.21 evidence is recorded above. The package remains a preview.

## 0.5 runtime route

On 2026-11-30, the installed Store package 26.1120.6357.0 was activated through its registered chatgpt-desktop.exe alias using ordinary-user helpers. Multiple isolated anonymous windows verified the actual original executable, native engine forwarding, loopback debugger ownership, app://- default-main-frame menu script, and rejection of disabled account actions. Original EXE and ASAR remained unchanged and the EXE signature remained valid.

The packaged runtime also passed a cold-launch probe without installing or copying the original app. Synthetic A→B→A on the same original engine through the new transport passed without exposing correlated private replies. Full logged-in avatar mounting, real account A→B→A, refresh after expiry, voice, multiple windows and Store updates remain unverified. This is a preview, not a broad support claim.

## Historical structural/copy acceptance

Preview scope: Windows x64; Microsoft Store Codex; Node 22.22 or newer.

Measured on 2026-11-30:

- Store package: `26.1120.6357.0`.
- Internal application: `26.1120.50957`.
- Engine: `0.171.0-alpha.13.2`.
- Source ASAR SHA-256:
  `c524092e7df40f372081771fe2afe1b2fdf4920c6df014c5432b4517a5330ba0`.
- Native connection and refresh response contract each match exactly once.
- The browser fixture checks closed/open avatar menus, an empty account list,
  inline switching status and selection changes. Added controls remain inside
  the fixture's native menu; this is not verification of the live native DOM.
- The isolated native integration test accepts synthetic external auth, reads
  back its identity and confirms no auth.json is persisted. Backend addresses are
  loopback and no inference request is made.

Passing unit tests and structural discovery are not evidence of successful real
account switching. Record each layer separately:

| Layer    | Required evidence                                                                      |
| -------- | -------------------------------------------------------------------------------------- |
| Source   | Original source hash unchanged; generated JS parses; native unpacked flags preserved   |
| Startup  | App copy opens; main IPC bridge and injected menu report ready                         |
| Menu     | Avatar menu contains Add account and keyboard-accessible saved account rows            |
| Login    | Official browser login completes; native identity matches saved metadata               |
| Switch   | A → B → A, actual engine identity agrees, current thread resumes correctly             |
| Refresh  | Expiry/401 path is handled by the selected account's helper                            |
| Busy     | Active turn, pending approval and active voice session cannot be switched away         |
| Recovery | Lost response, helper death, app restart, corrupt vault and expired login fail visibly |

Only publish support claims for completed layers. Other builds are provisional
even if structural discovery succeeds. Future native workspace/account interfaces
should replace the unstable external-token integration when they provide full
multi-user lifecycle support.
