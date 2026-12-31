# Feishu (user identity)

Linger CLI + Skill plugin for personal enterprise Feishu accounts. Reuses official lark-cli, with a constrained Node adapter and Skills adapted from official lark-im, lark-contact and lark-shared (MIT; notice bundled).

## 安装和测试

1. 在 Linger Computer 所在机器上按 [官方 CLI 指南](https://github.com/larksuite/cli)安装并初始化已批准的飞书企业应用配置。仅首次需要本地配置；详情：[setup](skills/feishu-user/references/setup.md)。
2. 在 Linger Desktop 的 Settings → Plugins 更新/安装 Marketplace Release 中的 feishu-1.1.0.zip，启用插件及 feishu-user skill，并连接 Computer。
3. 在 Agent 私聊中说「连接飞书」，同意只读权限，点击飞书官方授权链接，在浏览器完成授权，然后回到 Linger 说「已授权」。Agent 使用 CLI 验证 user 身份和权限。授权链接通过 Linger CLI 插件的 authorization.origins 协议呈现，不是 Settings 内的原生 Connect 按钮。
4. 尝试「列出我最近的飞书会话」「搜索和张三相关的上线消息」；发送需额外授权并明确确认接收者、正文、身份和预览，不应静默发送。
5. 单元测试：从仓库根目录执行 `node --test tests/feishu-user.test.mjs tests/feishu-auth.test.mjs`。

仅支持 user 身份（显式 --as=user）；不会绑定机器人。CLI app 配置/企业管理员审批仍可能需要。只读授权与发送授权分离。飞书官方设备授权链接仅允许 accounts.feishu.cn 和 open.feishu.cn；临时 device code 不进入聊天，凭证保留在官方 CLI 的本地存储。适配器不是操作系统级安全沙箱，其他 Agent 工具仍可能直接调用 CLI；需审查 Agent 权限并限制不可信内容。当前无主动监听、后台轮询、提醒或 Linger 核心变更。真实账户/桌面端、Windows 和 macOS 运行仍需验收。

## Upstream

- https://github.com/larksuite/cli
- https://github.com/larksuite/cli/tree/main/skills/lark-im
- https://github.com/larksuite/cli/tree/main/skills/lark-contact
- https://github.com/larksuite/cli/tree/main/skills/lark-shared

The bundled user-only skill is a curated adaptation of the official Skills, not a verbatim copy and intentionally excludes bot, generic API, and unrelated business domains.
