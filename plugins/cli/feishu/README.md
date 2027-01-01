# Feishu (user identity)

Linger CLI + Skill plugin for personal enterprise Feishu accounts. Reuses official lark-cli, with a constrained Node adapter and Skills adapted from official lark-im, lark-contact and lark-shared (MIT; notice bundled).

## 安装和测试

1. 在 Linger Desktop 安装/更新 **Feishu 1.2.0**，启用插件，连接 Computer。
2. 在 Agent 私聊提出飞书消息读取任务或「连接飞书」。首次使用会自动检测依赖；已有官方 CLI 就复用；没有则在确认后安装固定版本官方 npm 包（Node.js/npm 为前提）。
3. 如没有飞书企业应用配置，Agent 会在确认后启动官方应用注册，并尝试直接打开飞书页面；已有配置直接复用。回到私聊确认页面操作后，Agent 检查 User 授权，必要时再次打开官方 OAuth 页面。有效的授权无需重做。
4. 授权后回到会话说「已授权」，Agent 完成身份和所需权限验证、继续原任务。浏览器未自动打开时，使用聊天中精确的官方授权链接。发送另需确认权限、接收者和正文。
5. 单元测试：`node --test tests/feishu-user.test.mjs tests/feishu-auth.test.mjs tests/feishu-setup.test.mjs`。

仅支持 user 身份；不绑定机器人、不修改系统 PATH、不覆盖现有企业应用配置、不主动申请全部权限。自动安装使用官方 CLI 的校验安装器，存放在本地用户目录；Windows 直接调用原生 exe 而非 npm .cmd shim。官方 CLI 管理凭证，插件只保存短期注册状态。Linger 当前 CLI Skill 授权入口仍在私聊，不是 Settings 原生连接按钮。真实飞书账号、浏览器启动及长期运行的 Computer 环境仍需端到端验收。当前无主动监听或推送。

## Upstream

- https://github.com/larksuite/cli
- https://github.com/larksuite/cli/tree/main/skills/lark-im
- https://github.com/larksuite/cli/tree/main/skills/lark-contact
- https://github.com/larksuite/cli/tree/main/skills/lark-shared

The bundled user-only skill is a curated adaptation of the official Skills, not a verbatim copy and intentionally excludes bot, generic API, and unrelated business domains.
