#!/usr/bin/env bash
# Slackへの実際の許可は人が行うので，tokenの交換とsecretの有無は確かめない．
set -euo pipefail
base="${1:-}"
cd "$(dirname "$0")"

toml="$(nix eval --impure --json --expr "builtins.fromTOML (builtins.readFile \"$PWD/wrangler.toml\")")"
envs="$(jq -er '.env | select(type == "object" and length > 0) | keys[]' <<<"$toml")"
for ws in $envs; do
  e="$(jq -c --arg ws "$ws" '.env[$ws]' <<<"$toml")"
  for v in SLACK_SCOPES WORKSPACE_NAME SLACK_TEAM_ID SLACK_CLIENT_ID; do
    jq -e --arg v "$v" '.vars | has($v)' <<<"$e" >/dev/null || { echo "NG: [env.${ws}.vars]に${v}がない（varsは環境に継承されない）"; exit 1; }
  done
  m="slack/$ws.json"
  [[ -f "$m" ]] || { echo "NG: ${m}がない"; exit 1; }
  jq -e --argjson e "$e" '(.oauth_config.scopes.user | sort) == ($e.vars.SLACK_SCOPES | split(",") | sort)' "$m" >/dev/null \
    || { echo "NG: ${m}のuser scopeが[env.${ws}.vars]のSLACK_SCOPESと違う"; exit 1; }
  jq -e --argjson e "$e" '.oauth_config.redirect_urls | length > 0 and all(test("^https://\($e.name)\\.[^./]+\\.workers\\.dev/callback$"))' "$m" >/dev/null \
    || { echo "NG: ${m}のredirect_urlsがhttps://$(jq -r .name <<<"$e").<subdomain>.workers.dev/callbackでない"; exit 1; }
done
[[ -n "$base" ]] || { echo OK; exit 0; }

loc="$(curl -s -o /dev/null -w '%{redirect_url}' "$base/login")"
for p in client_id= scope= redirect_uri= state= team=; do
  [[ "$loc" == https://slack.com/oauth/v2_user/authorize?*"$p"* ]] || { echo "NG: /login の転送先に $p がない: $loc"; exit 1; }
done
[[ "$loc" != *"client_id=&"* ]] || { echo "NG: SLACK_CLIENT_ID が空"; exit 1; }

code="$(curl -s -o /dev/null -w '%{http_code}' "$base/callback?code=x&state=forged")"
[[ "$code" == 400 ]] || { echo "NG: cookie なしの state を拒否していない（$code）"; exit 1; }

echo OK
