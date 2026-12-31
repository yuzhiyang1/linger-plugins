# Email (IMAP / SMTP) for Linger

一个多邮箱聚合的本地 MCP + Skill 插件。无需第三方连接器平台或额外服务。
使用 ImapFlow、MailParser、Nodemailer、MCP SDK。安装包内附构建后的 Node 服务和 Windows/macOS/Linux 启动器，不需要运行 npm install。

## 配置

在 Linger Desktop **Settings → Plugins → Email** 中填写快捷配置。QQ、163、126、腾讯企业邮箱各有邮箱地址和授权码输入框；未使用的成对字段留空。邮箱网页端需要先开启 IMAP（如果需发信，再开启 SMTP），通常使用专用客户端授权码，不要把登录密码或授权码发送给 Agent。

| 类型 | IMAP (TLS) | SMTP (TLS) |
| --- | --- | --- |
| qq | imap.qq.com:993 | smtp.qq.com:465 |
| 163 | imap.163.com:993 | smtp.163.com:465 |
| 126 | imap.126.com:993 | smtp.126.com:465 |
| exmail | imap.exmail.qq.com:993 | smtp.exmail.qq.com:465 |

以上是默认主机；具体账户/企业管理员策略可能不同。其他企业邮件服务选 custom。

### 同一服务商多个账号或其他邮箱

Linger 目前只支持固定清单输入框，没有可重复的账号卡片或服务商下拉框，因此额外账号使用 **其他或多个账号 (JSON)** 密钥字段（类型为 secret，复用宿主加密凭证存储）。示例仅为占位，不包含真实凭证：

```json
[
  {"type":"qq","email":"other@qq.com","password":"<授权码>"},
  {"type":"custom","id":"work","email":"me@example.com","password":"<授权码>","imapHost":"imap.example.com","imapPort":993,"smtpHost":"smtp.example.com","smtpPort":587}
]
```

支持 qq、163、126、exmail、custom；最多 20 个账号（包括快捷输入字段）。自定义邮箱可不填 SMTP 主机；仅用于读取时建议如此。IMAP 使用隐式 TLS；SMTP 587 强制 STARTTLS，其余端口使用隐式 TLS。证书错误不降级为明文。不能通过 Agent 修改凭证。修改或删除账号请在插件设置操作。

SMTP 默认关闭。只在你确实需要发送邮件时在插件设置将 **允许 SMTP 发送** 填写为 `true`。Agent 必须先预览，再等待你确认后发送。摘要绑定并非可信人机审批机制；有工具调用权限的 Agent 仍可取得预览摘要并调用发送。建议优先以只读方式测试，不要授予不可信 Agent 权限。

## 功能

- 列出账号、文件夹；按关键词、发件人、主题、未读状态搜索一个或多个邮箱（默认 7 天，最多 90 天，最多 50 条）。
- 读取指定邮箱内邮件正文、附件元数据。搜索返回 account_id、type、mailbox、UID 和 UIDVALIDITY，读取需匹配；不会修改已读标记。邮件正文最多 2 MiB，返回文本最多 24,000 字符。
- 发信与回复纯文本，限定 1–5 个收件人，发送前确认。SMTP 接受不等于最终送达；无自动重试。
- 尚未实现附件下载/上传、OAuth、邮箱同步后台任务、IMAP IDLE 或主动提醒。不是 Gmail OAuth 连接器的替代品。
- 数据仅在本机 MCP 和指定邮件服务器之间传输；Agent 读取的内容会被传给所选模型。预设服务器之外，仅连接所有者配置的自定义服务器；许可应符合企业规定。

## 安装和验收

使用插件市场发布的 email-1.0.0.zip，启用插件并配置测试邮箱。节点依赖已打包，只需要 Node（Linger Computer 通常包含 Node）。启用后另开一轮 Agent 对话，依次测试：「列出邮箱账号」「搜索最近 7 天未读邮件」「读取这一封邮件」。用测试邮箱验证后，再开启 SMTP，向自己发送测试邮件。Windows、macOS 真实邮箱及 Linger 桌面集成尚需验收。

## 开发

在插件目录 docs/ 下使用 Node 20+（CI 使用 24）：
```sh
npm ci --ignore-scripts
npm run build
npm test
```
包内 `bin/email-server.cjs` 为锁定依赖打包后的生成文件，源代码在 docs/。不要提交 node_modules。启动器通过相对自身路径定位服务；Windows 使用 .cmd，macOS/Linux 使用 shell 脚本。依赖许可见 bin/THIRD_PARTY_LICENSES.txt。卸载插件会撤销宿主配置，不会给邮箱服务器执行注销或删除邮件；在邮箱设置撤销授权码可停止提供商侧访问。

Before running the official marketplace packager locally, remove the build-only `docs/node_modules` directory (or build in a temporary checkout); the packager rejects symbolic links even in excluded docs directories.
