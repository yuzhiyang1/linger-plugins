# User identity setup

Adapted from the official [lark-shared skill](https://github.com/larksuite/cli/tree/main/skills/lark-shared) and [CLI guide](https://github.com/larksuite/cli/blob/main/README.zh.md).

First-time setup: the owner performs these commands on Linger's Computer, not in a public chat. Install the official npm package and configure an approved Feishu CN app once:

```sh
npx @larksuite/cli@latest install
lark-cli --version
lark-cli config init
```

Choose the Feishu CN enterprise account and an approved app configuration; the app administrator may need to enable corresponding user scopes and publish the app. Do not create/bind a messaging bot. Use the existing configuration if authorized. Verify the owner user in the status output in the terminal, not the bot state. Exact scope availability varies by tenant and CLI version. If a scope is unavailable, authorize the smallest reported missing user scope, only after owner consent. Do not authorize all domains.

After configuration, say **连接飞书** in a private Linger chat with the Feishu skill enabled and the Computer active. Approve the read scopes, click the Feishu authorization link, and return to say **已授权**. The skill uses official device-flow commands with separate start and completion; it stores only a temporary pending device code locally, never in the chat. The official CLI maintains credentials. The app ID/profile must remain unchanged during authorization. A new app (if needed and approved by the owner) can be configured from the terminal with `lark-cli config init --new`, which provides its own official setup link and waits for completion; this is separate from user OAuth.

For terminal-only fallback (including CLI versions that do not support split device flow):
```sh
lark-cli auth login --scope "im:chat:read im:message:readonly search:message"
lark-cli auth status --json --verify
```

For optional writes, separately request the additional scope consent in Linger; the terminal-only fallback requests both read and write scopes, so a reauthorization does not deliberately omit read access:
```sh
lark-cli auth login --scope "im:chat:read im:message:readonly search:message im:message.send_as_user im:message"
```

For colleague lookup, grant only the user scope actually reported missing by the official CLI. Never request bot scopes. CLI versions may differ; use official `--help` and its authorization flow. The CLI manages its own local credentials. The plugin does not store or send access or refresh tokens; temporary pending device state is held under the local OS user profile (and discarded on completion, cancellation or when expiry is detected). It does not change security settings or install dependencies without consent.
If the official installer installs global skills too, don't enable their unrestricted Feishu commands in Linger for this user-only workflow.

On Windows the adapter uses the official native lark-cli.exe on PATH or the native binary inside the global npm package on PATH (never a .cmd shim). Restart the Computer Agent after installing so it receives the updated PATH.

Uninstalling this plugin does not revoke CLI auth. To remove local user credentials, the owner can run `lark-cli auth logout` (may affect other clients using that same CLI config), and revoke the application authorization in Feishu if desired.
