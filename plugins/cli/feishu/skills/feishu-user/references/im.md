# IM workflows (user only)

Adapted from official [lark-im](https://github.com/larksuite/cli/tree/main/skills/lark-im) and [lark-contact](https://github.com/larksuite/cli/tree/main/skills/lark-contact) skills. The adapter fixes the business command and user identity; these names describe the underlying official shortcuts, not alternative commands.

| Local action | Official shortcut | Notes |
| --- | --- | --- |
| chats | im +chat-list | Includes p2p and group; active_time sort |
| find-chat | im +chat-search | Search by group name |
| find-user | contact +search-user | Search known colleagues by name |
| history | im +chat-messages-list | oc_ chat or ou_ peer; latest 20 |
| search | im +messages-search | keyword; check pagination |
| get | im +messages-mget | om_ IDs, max 50 |
| preview-send / send | im +messages-send | user; exact text payload, idempotency key |
| preview-reply / reply | im +messages-reply | user; exact text payload, idempotency key |

IDs: oc_ denotes conversation, ou_ denotes user, om_ denotes message. Never invent them. Results may not contain the whole history, deleted messages or restricted conversations. A direct message uses the peer's open_id; the CLI resolves the existing P2P conversation. CI and the adapter do not prove tenant permissions.

Use the absolute script path for this skill in all examples below instead of the placeholder:

```sh
node "/path/to/feishu-user/scripts/lark-user.mjs" chats
node "/path/to/feishu-user/scripts/lark-user.mjs" find-user "张三"
node "/path/to/feishu-user/scripts/lark-user.mjs" history ou_example
node "/path/to/feishu-user/scripts/lark-user.mjs" search "上线"
node "/path/to/feishu-user/scripts/lark-user.mjs" get om_example
node "/path/to/feishu-user/scripts/lark-user.mjs" preview-send ou_example unique-request-01 "明天开会"
# After explicit owner confirmation of recipient, exact text and user identity:
node "/path/to/feishu-user/scripts/lark-user.mjs" send ou_example unique-request-01 "明天开会"
```

For a reply replace preview-send/send with preview-reply/reply and use the target message ID. To read further, supply the returned page token as the final positional argument of chats, find-chat, history or search. Only continue as required for the owner's question. When the CLI returns a user-friendly message link, include it as evidence.

For reference, the official CLI result envelope uses `ok`, `identity`, `data` and `meta` on success; error messages and permission failures must not be interpreted as empty successful results. The CLI can exit 10 to demand risk approval; stop and report instead of bypassing.
