# 纯插件接口核查

核查日期：2026-11-30。目标限定为：原版 Windows App、原有头像下拉菜单内添加/切换账号、通过普通插件添加和卸载控制功能、不安装额外加载器或独立副本。

## 结论

找到了真正的插件 UI 入口机制 `openai/ui.entrypoints`，但本轮没有找到满足上述头像位置要求的注册接口。该结论覆盖本机版本和本轮检查到的上游实现，不能推断所有未来版本都不可能支持。

普通插件可以登记自己的 UI 入口，用户点击即可打开，并不必然需要 AI 再执行安装。缺口在于原生头像菜单没有接入这个插件入口机制。前面提供的安装器包装和加载器开关均不符合本次纯插件约束。

## 本机原始归档证据

直接读取微软商店包 `OpenAI.Codex` 版本 `26.1120.6357.0` 的原始 `app.asar`，未依赖先前经过补丁处理的提取目录。

- 原始 ASAR SHA-256：`c524092e7df40f372081771fe2afe1b2fdf4920c6df014c5432b4517a5330ba0`。
- 原始 preload 不含本项目的 `local-account-menu:v1` 标记。
- 客户端 schema 位于 `webview/assets/async/49792.d8d33ace73.js` 的 `F1A5` 模块。本轮用 AST 读取其入口判别联合，得到 `file`、`global`、`thread`、`deepLink`。`global` 的字段是 `type`、`greeting`、`header`、`quickAction`；没有头像或 profile 位置字段。
- `quickAction` 的消费者位于 `webview/assets/async/163341.a0e14d03d9.js`，构建的是 MCP 应用侧栏条目及其动作，不能据此声称可以挂到头像菜单。
- 头像菜单实现位于 `webview/assets/async/944055.1e904d022f.js`。其中原生账号相关入口接收 `appServices.workspaceSwitching`，由工作区切换开关控制；本轮未发现它消费上述插件入口注册表的路径。
- 原始 `electronBridge` 有 `showContextMenu`，属于内部 renderer 的临时上下文菜单调用。本轮未发现普通插件可借它注册原有头像菜单项的接口。

上述 schema 文件 SHA-256：`c08e14256566537b430f8c35ea52287e363305711254a1b327b64d1023bf1b0e`。原始 preload SHA-256：`31ed590aefeb821468617ff1ea47cebfe2e98b434918421993e2d49694c938ce`。机器可读核查结果保存在本地 `.build/interface-research/current-app-evidence.json`；其中不包含凭证。

## 官方插件扩展

[官方扩展文档](https://developers.openai.com/plugins/build/extensions)与[协议规范](https://github.com/openai/mcp-extensions/blob/main/docs/spec.md)支持侧栏、会话页签、文件查看器、深链接、插件设置及其他 MCP UI 能力。规范把静态入口放在侧栏、会话和文件处理位置；本轮没有找到 avatar/profile-menu 入口。

[TypeScript SDK 示例](https://github.com/openai/mcp-extensions/blob/main/typescript/README.md)确实包含 global 入口的 `quickAction`。本机渲染代码确认它用于 MCP 应用侧栏快捷动作，是可用功能，但位置不符合当前要求。

本机导出的 `HookEventName` 有 14 个会话、模型和工具生命周期事件，没有插件安装/卸载事件。[官方 Hooks 文档](https://learn.chatgpt.com/docs/hooks)同样将其定义为 agent 循环钩子。缺少安装脚本回调不妨碍平台管理已注册的插件 UI；不能用它解释所有纯插件都不可行。

## 账号协议

本机 `ClientRequest` schema 中已登记的账号会话方法只有：

| 方法                    | 已核实用途                 |
| ----------------------- | -------------------------- |
| `accountSession/list`   | 当前托管登录及其工作区信息 |
| `accountSession/switch` | 在该登录下选择工作区       |

上游 [account.rs](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/v2/account.rs)存在 `AccountSessionsAddParams` 和 `AccountSessionsLogoutParams`。但本轮检查的 [RPC 注册表 common.rs](https://github.com/openai/codex/blob/main/codex-rs/app-server-protocol/src/protocol/common.rs)未登记对应的 `accountSession/add` 或 `accountSession/logout`，本机 schema 也没有它们。它们不能被当作已经可调用的完整多账号接口。

[App Server 说明](https://github.com/openai/codex/blob/main/codex-rs/app-server/README.md)将当前会话切换描述为实验性工作区切换。`account/login/start` 的外部令牌方式是另一个内部、不稳定的宿主接口，不会自行赋予普通插件头像菜单位置。

## 已排除的其他线索

- Electron 主进程中的 `registerPreloadScript` 命中属于 Sentry 的 preload 注入实现；`loadExtension` 命中属于 React DevTools，不是面向用户插件的通用 renderer 加载协议。
- 搜索到的第三方账号切换项目主要采用重启、独立伴随工具、浮层或原版补丁。本轮没有找到已经验证的“普通插件直接挂载原版头像菜单”的实现。搜索结果并非所有项目的穷尽证明。

## 本轮边界

只读取文档、源码、归档和协议 schema。没有执行安装/卸载、没有请求系统提权、没有修改原版文件，没有切换账号或执行推理。没有生成或交付新的可用插件声明。

## 当前运行连接与免重启边界

再次直接读取原始 ASAR 的 `.vite/build/app-server-host.js`，确认本版本的本地共享 daemon 分支明确要求 `"win32" !== process.platform`；Windows 本地分支创建 stdio transport。当前原版 app-server 进程无 daemon 或 listen 参数，检查该 app-server 与宿主的 TCP 监听未发现可供外部工具连接的端口。不能用其他平台的共享 daemon 方案推断本机已可外部接管。证据保存在 `.build/interface-research/live-switch-transport.json`。

原生 `account/login/start` 是候选运行时登录入口，本项目控制器已有调用原型，但原版连接接入、界面状态同步及真实双账号 A→B→A 均未完成实机验证。它不是已完成的免重启产品。现有普通插件没有获得该连接的调用权限或头像挂载入口。

“每次换号免重启”与“首次接入原版修改也完全免重启”是两个不同条件。本轮只做只读检查，没有关闭、重开或修改原版，没有切换任何真实账号。
