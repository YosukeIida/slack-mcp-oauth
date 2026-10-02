# slack-mcp-oauth

Slack 公式の MCP サーバー（`https://mcp.slack.com/mcp`）を OpenClaw などのエージェントから使うための user token を、ワークスペースのメンバーが自分で受け取る OAuth の受け口（Cloudflare Worker）。

- Slack の app はワークスペースに 1 つだけ作り、全員で共用する（app の枠を人数分使わない）。
- 公式 MCP は Slack に登録された app を通した OAuth しか受け付けず、token の受け取りに app の client secret が要る（`client_secret_post`、動的クライアント登録なし）。secret はこの Worker だけが持つ。
- token は保存しない。許可したブラウザにだけ一度表示する。
- Claude Code / claude.ai からは claude.ai の Slack コネクタを使えばよく、この受け口は要らない。

## 構成

| 場所 | 内容 |
|---|---|
| `src/index.js` | `/`（説明）、`/login`（Slack の認可へ）、`/callback`（token を受け取って表示） |
| `wrangler.toml` | ワークスペース名・team ID・client ID・scope（公式 MCP が対応する user scope の全部） |
| Worker の secret | `SLACK_CLIENT_SECRET` |

## 立ち上げ（ワークスペースごとに 1 回）

1. `direnv allow`（devshell に wrangler が入る）。`wrangler login`。以下の `<ws>` は `wrangler.toml` の環境名（`tmllab`・`nutmeg`）
2. `wrangler deploy --env <ws>` で Worker の URL（`https://slack-mcp-oauth-<ws>.<subdomain>.workers.dev`）を確かめる
3. Slack で内部 app を作る（user scope は `wrangler.toml` の `SLACK_SCOPES`、Redirect URL は `<Worker の URL>/callback`）。「Agents」の「Slack Model Context Protocol (MCP) Server」を有効にする
4. `wrangler.toml` の `[env.<ws>.vars]` の `SLACK_CLIENT_ID` を埋め、`wrangler secret put SLACK_CLIENT_SECRET --env <ws>`、`wrangler deploy --env <ws>`
5. `./check.sh <Worker の URL>` で受け口の動作を確かめる

## メンバーの使い方

1. Worker の URL を開き、「Slack で許可する」
2. 表示された token をファイル（例: `~/.secrets/slack-user-token`、権限 600）に置く
3. エージェントの MCP 設定で、`https://mcp.slack.com/mcp`（Streamable HTTP）に `Authorization: Bearer <token>` を付けて接続する

取り消しは Slack の「アプリを管理する」からこの app の許可を外す（token も無効になる）。
