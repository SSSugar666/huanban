---
name: account-menu
description: 检查 Windows Codex 社区头像账号菜单的运行时桥和插件开关状态，排查此插件的接入故障。不处理普通登录，也不参与日常账号切换。
---

0.5 通过当前用户的本地启动桥打开签名原版，不替换原程序文件，不创建客户端副本。首次接入会请求正常重开一次；运行中添加和切换账号在原有头像菜单完成，无需调用本技能或让 AI 安装。

已有同名插件条目可继续作为功能开关，不必重复上传。通过「Codex（头像账号菜单）」入口打开原版才加载桥；未接入的原入口冷启动不会加载。停用或卸载插件撤掉菜单并拒绝新账号操作，保留当前登录、任务和加密账号数据。本地启动组件保留。

诊断读取 %LOCALAPPDATA%/CodexAccountMenu/runtime-launch-result.json 和 RuntimeSessions/active.json 指向计划目录中的 events.jsonl。计划包含启动路径、PID、时间与端口，不含账号令牌。仅汇报固定状态码；不得读取或展示保险库、原生 auth.json、cookie 或令牌。

native_ready 表示引擎协议连接已建立；renderer_attached 和 renderer_ready 表示实际主 frame 的脚本已加载；avatar_controls_mounted 才表示真实头像菜单内挂载。以上都不等于真实双账号或续期验收通过。插件库存无法确认时保持关闭，不能从已有缓存推断启用。

用户明确请求启用本机接入时，可运行配套 0.5 Runtime 接入程序，遵循本次会话已有授权。正常关闭被拒绝时停止，不强杀原版任务。0.4 的受保护文件原位方案在本机已失败，不运行旧 OriginalPatch 安装器，也不为 0.5 执行原文件还原。
