const SCOPE = "https://www.googleapis.com/auth/calendar.events.owned";
const GOOGLE = {
  name: "Google", token: "https://oauth2.googleapis.com/token", authorization: "https://accounts.google.com/o/oauth2/v2/auth",
  scope: SCOPE, grant: SCOPE, host: "127.0.0.1", options: { access_type: "offline", prompt: "select_account consent" }
};
const OUTLOOK = {
  name: "Outlook", token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
  authorization: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
  scope: "https://graph.microsoft.com/Calendars.ReadWrite offline_access", grant: "Calendars.ReadWrite",
  host: "localhost", options: { prompt: "select_account" }
};

function parseClient(value) {
  const client = value?.installed;
  if (!client || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client.client_id) ||
      typeof client.client_secret !== "string" || !client.client_secret) {
    throw new Error("请选择 Google Cloud 下载的「桌面应用」客户端 JSON。");
  }
  return { client_id: client.client_id, client_secret: client.client_secret };
}

async function exchange(request, fields, provider = GOOGLE) {
  const jsonEndpoint = fields.grant_type === "authorization_code" && provider.jsonCodeEndpoint;
  const response = await request({ url: jsonEndpoint || provider.token, method: "POST", throw: false,
    contentType: jsonEndpoint ? "application/json; charset=utf-8" : "application/x-www-form-urlencoded",
    body: jsonEndpoint ? JSON.stringify(fields) : new URLSearchParams(fields).toString() });
  if (provider.checkTokens) return provider.checkTokens(response);
  if (response.status !== 200) {
    if (response.json?.error === "invalid_grant") throw new Error("授权已失效，请重新连接日历。");
    throw new Error(provider.name + " 授权失败，请检查网络和应用注册设置。");
  }
  return response.json;
}

function authorize({ client, request, openBrowser, signal, provider = GOOGLE }) {
  const http = window.require("node:http");
  const crypto = window.require("node:crypto");
  const state = crypto.randomBytes(32).toString("hex");
  const verifier = crypto.randomBytes(48).toString("base64url");
  const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
  return new Promise((resolve, reject) => {
    let redirect;
    let accepted = false;
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      if (req.method !== "GET" || url.pathname !== "/callback" || accepted || url.searchParams.get("state") !== state) {
        res.writeHead(400).end();
        return;
      }
      accepted = true;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      res.end("DailyFlow 已收到登录回调，请返回 Obsidian 查看最终连接结果。");
      try {
        const code = url.searchParams.get("code");
        if (!code) throw new Error("日历授权已取消。");
        const tokens = await exchange(request, { ...client, grant_type: "authorization_code",
          code, redirect_uri: redirect, code_verifier: verifier }, provider);
        if (!tokens.refresh_token || !tokens.access_token || (provider.grant &&
            !tokens.scope?.split(" ").some(value => value === provider.grant || value === "https://graph.microsoft.com/" + provider.grant))) {
          throw new Error("未获得日程读写授权，请重新连接。");
        }
        finish(null, tokens);
      } catch (error) { finish(error); }
    });
    const cancel = () => finish(new Error("日历授权已取消。"));
    const timer = setTimeout(() => finish(new Error("登录超时，请重试。")), 180000);
    function finish(error, value) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      server.close();
      if (error) reject(error); else resolve(value);
    }
    server.once("error", error => finish(new Error(error.code === "EADDRINUSE" && provider.port
      ? "本机端口 " + provider.port + " 已占用，请结束其他登录后重试。"
      : "无法打开本机授权回调，请检查网络权限。")));
    signal.addEventListener("abort", cancel, { once: true });
    server.listen(provider.port || 0, "127.0.0.1", async () => {
      redirect = "http://" + provider.host + ":" + server.address().port + "/callback";
      const params = new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect,
        response_type: "code", scope: provider.scope, ...provider.options,
        code_challenge_method: "S256", code_challenge: challenge, state });
      try { await openBrowser(provider.authorization + "?" + params); }
      catch { finish(new Error("无法打开系统浏览器，请重试。")); }
    });
  });
}

module.exports = { GOOGLE, OUTLOOK, parseClient, exchange, authorize };
