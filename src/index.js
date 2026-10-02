// Slack 公式 MCP サーバー（https://mcp.slack.com/mcp）を OpenClaw などから使うための user token を、
// ワークスペースのメンバーが自分で受け取る OAuth の受け口。app は 1 つを全員で共用する。
// token は保存しない。許可したブラウザにだけ一度表示する。

const AUTHORIZE_URL = "https://slack.com/oauth/v2_user/authorize";
const TOKEN_URL = "https://slack.com/api/oauth.v2.user.access";
const STATE_COOKIE = "slack_oauth_state";

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const redirectUri = `${url.origin}/callback`;
    switch (url.pathname) {
      case "/":
        return page(env, landing(env));
      case "/login":
        return login(env, redirectUri);
      case "/callback":
        return callback(req, env, url, redirectUri);
      default:
        return new Response("Not found", { status: 404 });
    }
  },
};

function login(env, redirectUri) {
  const state = crypto.randomUUID();
  const query = new URLSearchParams({
    client_id: env.SLACK_CLIENT_ID,
    scope: env.SLACK_SCOPES,
    redirect_uri: redirectUri,
    state,
    team: env.SLACK_TEAM_ID,
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${AUTHORIZE_URL}?${query}`,
      "Set-Cookie": stateCookie(state, 600),
    },
  });
}

async function callback(req, env, url, redirectUri) {
  const fail = (message, status = 400) => page(env, failure(message), status);

  const denied = url.searchParams.get("error");
  if (denied) return fail(`Slack で許可されませんでした（${denied}）。`);

  // state は login で発行した cookie と照合する（CSRF 対策）。
  const state = url.searchParams.get("state");
  if (!state || state !== readCookie(req, STATE_COOKIE)) {
    return fail("最初からやり直してください（state が一致しません）。");
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    body: new URLSearchParams({
      code: url.searchParams.get("code") ?? "",
      client_id: env.SLACK_CLIENT_ID,
      client_secret: env.SLACK_CLIENT_SECRET,
      redirect_uri: redirectUri,
    }),
  });
  const data = await res.json();
  if (!data.ok) return fail(`token を受け取れませんでした（${data.error}）。`, 502);

  // 応答の形は oauth.v2.access（authed_user の下）と oauth.v2.user.access（直下）の両方を受ける。
  const user = data.authed_user ?? data;
  const token = user.access_token;
  if (!token) return fail("応答に token がありませんでした。", 502);
  if (data.team?.id !== env.SLACK_TEAM_ID) {
    return fail("このワークスペースのアカウントでしか使えません。", 403);
  }

  return page(
    env,
    issued({
      token,
      refreshToken: user.refresh_token,
      userId: user.id ?? data.user_id,
      teamName: data.team?.name ?? env.SLACK_TEAM_ID,
      scope: user.scope ?? data.scope ?? "",
    }),
  );
}

function landing(env) {
  return `
    <h1>${esc(env.WORKSPACE_NAME)} の Slack MCP 用 token</h1>
    <p>OpenClaw などのエージェントから Slack 公式の MCP サーバー（<code>https://mcp.slack.com/mcp</code>）を使うための、
    あなた自身の user token を発行します。Claude Code や claude.ai から使う場合は、claude.ai の Slack コネクタを使ってください（この token は要りません）。</p>
    <p>この token は、あなたが Slack でできることをあなたとして実行できます。発行後はパスワードと同じように扱ってください。</p>
    <p><a class="button" href="/login">Slack で許可する</a></p>`;
}

function issued({ token, refreshToken, userId, teamName, scope }) {
  const refresh = refreshToken
    ? `<h2>Refresh token</h2><textarea readonly rows="2">${esc(refreshToken)}</textarea>`
    : "";
  return `
    <h1>token を発行しました</h1>
    <p>${esc(teamName)} / ${esc(userId)}。この画面を閉じると二度と表示できません（サーバーには保存していません）。</p>
    <h2>User token</h2>
    <textarea id="token" readonly rows="2">${esc(token)}</textarea>
    <p><button type="button" onclick="navigator.clipboard.writeText(document.getElementById('token').value).then(()=>this.textContent='コピーしました')">コピー</button></p>
    ${refresh}
    <h2>使い方</h2>
    <p>MCP サーバー <code>https://mcp.slack.com/mcp</code>（Streamable HTTP）に、<code>Authorization: Bearer &lt;token&gt;</code> のヘッダーを付けて接続します。
    token は設定ファイルに直接書かず、ファイル（例: <code>~/.secrets/slack-user-token</code>、権限 600）に置いて参照してください。</p>
    <p>不要になったら、Slack の「アプリを管理する」からこの app の許可を取り消してください（token も無効になります）。</p>
    <details><summary>許可された scope</summary><p><code>${esc(scope)}</code></p></details>`;
}

function failure(message) {
  return `<h1>うまくいきませんでした</h1><p>${esc(message)}</p><p><a href="/">最初に戻る</a></p>`;
}

function page(env, body, status = 200) {
  const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Slack MCP token</title>
<style>
body{font-family:system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#1d1c1d}
textarea{width:100%;font-family:ui-monospace,monospace;font-size:.85rem}
.button,button{display:inline-block;background:#4a154b;color:#fff;padding:.5rem 1rem;border:0;border-radius:4px;text-decoration:none;cursor:pointer}
code{background:#f4f4f4;padding:0 .2rem}
</style></head><body>${body}</body></html>`;
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      // token を含む画面をキャッシュ・Referer・埋め込みで漏らさない。
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; frame-ancestors 'none'",
      // state は一度きり。login 以外の応答では消す。
      "Set-Cookie": stateCookie("", 0),
    },
  });
}

function stateCookie(value, maxAge) {
  return `${STATE_COOKIE}=${value}; Path=/callback; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

function readCookie(req, name) {
  for (const part of (req.headers.get("Cookie") ?? "").split(/;\s*/)) {
    const i = part.indexOf("=");
    if (part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
