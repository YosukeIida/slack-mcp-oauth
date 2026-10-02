#!/usr/bin/env bash
# デプロイした受け口の動作確認。Slack への実際の許可は人が行うので、ここでは入口と拒否の経路だけを確かめる。
set -euo pipefail
base="${1:?usage: ./check.sh <Worker の URL>}"

loc="$(curl -s -o /dev/null -w '%{redirect_url}' "$base/login")"
for p in client_id= scope= redirect_uri= state= team=; do
  [[ "$loc" == https://slack.com/oauth/v2_user/authorize?*"$p"* ]] || { echo "NG: /login の転送先に $p がない: $loc"; exit 1; }
done
[[ "$loc" != *"client_id=&"* ]] || { echo "NG: SLACK_CLIENT_ID が空"; exit 1; }

code="$(curl -s -o /dev/null -w '%{http_code}' "$base/callback?code=x&state=forged")"
[[ "$code" == 400 ]] || { echo "NG: cookie なしの state を拒否していない（$code）"; exit 1; }

echo OK
