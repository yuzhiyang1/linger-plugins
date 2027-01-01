# Feishu (user identity)

Linger CLI + Skill plugin for personal enterprise Feishu accounts. Reuses official lark-cli, with a constrained Node adapter and Skills adapted from official lark-im, lark-contact and lark-shared (MIT; notice bundled).

## 安装和测试

1. 在 Linger Desktop 安装/更新 **Feishu 1.3.0**，启用插件，连接 Computer。
2. 在 Agent 私聊提出飞书消息读取任务或「连接飞书」。首次使用会自动检测依赖；已有官方 CLI 就复用；没有则在确认后安装固定版本官方 npm 包（Node.js/npm 为前提）。
3. 已有 CLI 企业应用配置直接复用；尚未配置时，确认打开本机配置表单，填写已创建的飞书企业应用的 App ID 和 App Secret。不会创建新应用，App Secret 不进入 Agent 对话。
4. 本地表单提交后直接跳转官方 User OAuth 页面；已有有效授权则跳过。在飞书同意相应权限，回到会话说「已授权」，Agent 完成验证并继续原任务。发送另需确认权限、接收者和正文。
5. 单元测试：`node --test tests/feishu-user.test.mjs tests/feishu-auth.test.mjs tests/feishu-setup.test.mjs`。

仅支持 user 身份；不绑定机器人、不创建飞书应用、不修改系统 PATH、不覆盖现有工作配置、不主动申请全部权限。现有企业应用必须具备对应 User scopes。自动安装使用官方 CLI 校验安装器；Windows 直接调用原生 exe。应用配置只在本机随机端口的临时表单收取密钥，通过 stdin 交给官方 CLI；凭证由官方 CLI 管理。真实企业账号、浏览器启动和 Linger 内的端到端验收仍需在用户电脑进行。当前无主动监听或推送。

## Upstream

- https://github.com/larksuite/cli
- https://github.com/larksuite/cli/tree/main/skills/lark-im
- https://github.com/larksuite/cli/tree/main/skills/lark-contact
- https://github.com/larksuite/cli/tree/main/skills/lark-shared

The bundled user-only skill is a curated adaptation of the official Skills, not a verbatim copy and intentionally excludes bot, generic API, and unrelated business domains.
