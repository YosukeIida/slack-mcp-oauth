# slack-mcp-oauth

Slack公式のMCPサーバー（`https://mcp.slack.com/mcp`）をOpenClawなどのエージェントから使うためのuser tokenを，ワークスペースのメンバーが自分で受け取るOAuthの受け口（Cloudflare Worker）．

- Slackのappはワークスペースに1つだけ作り，全員で共用する（appの枠を人数分使わない）．
- 公式MCPはSlackに登録されたappを通したOAuthしか受け付けず，tokenの受け取りにappのclient secretが必要である（`client_secret_post`，動的クライアント登録なし）．secretはこのWorkerだけが持つ．
- tokenは保存しない．許可したブラウザにだけ一度表示する．
- Claude Codeは，ワークスペースに入っているClaudeのappをOAuthで使い，ワークスペースごとに名前を分けたuser scopeのMCPサーバー（`slack-<ワークスペース名>`）として足す．claude.aiのチャットでは，claude.aiのSlackコネクタを使う．どちらもこのWorkerを通さない．

## 構成

| 場所 | 内容 |
|---|---|
| `src/index.js` | `/`（説明），`/login`（Slackの認可へ），`/callback`（tokenを受け取って表示） |
| `wrangler.toml` | ワークスペースごとの環境（`[env.<ws>]`）．ワークスペース名・team ID・client ID・user scope |
| `slack/<ws>.json` | Slackのappのmanifest（Redirect URLとuser scope） |
| Workerのsecret | `SLACK_CLIENT_SECRET` |
| `check.sh` | `wrangler.toml`と`slack/<ws>.json`の食い違いを確かめる．WorkerのURLを渡すと，`/login`の転送先と，cookieの無い`state`の拒否も確かめる．tokenの交換とsecretの有無は確かめない |

## 立ち上げ（ワークスペースごとに1回）

1. `direnv allow`（devshellにwranglerが入る）．`wrangler login`
2. `wrangler.toml`に既存の環境を写して`[env.<ws>]`と`[env.<ws>.vars]`を足し，`name`・`WORKSPACE_NAME`・`SLACK_TEAM_ID`を書き換える．`SLACK_CLIENT_ID`は空にしておく
3. `wrangler deploy --env <ws>`でWorkerのURL（`https://slack-mcp-oauth-<ws>.<subdomain>.workers.dev`）を確かめる
4. 既存の`slack/*.json`を写して`slack/<ws>.json`を作り，`./check.sh`が通るまで直す．Slackでこのmanifestから内部appを作り，「Agents」の「Slack Model Context Protocol (MCP) Server」を有効にする
5. `SLACK_CLIENT_ID`を埋め，`wrangler secret put SLACK_CLIENT_SECRET --env <ws>`，`wrangler deploy --env <ws>`
6. `./check.sh <WorkerのURL>`

## メンバーの使い方

1. WorkerのURLを開き，「Slack で許可する」
2. 表示されたtokenをファイル（例: `~/.secrets/slack-user-token`，権限600）に置く
3. エージェントのMCP設定で，`https://mcp.slack.com/mcp`（Streamable HTTP）に`Authorization: Bearer <token>`を付けて接続する

取り消しはSlackの「アプリを管理する」からこのappの許可を外す（tokenも無効になる）．
