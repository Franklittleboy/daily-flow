const SCOPE = "https://www.googleapis.com/auth/calendar.events.owned";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

function parseClient(value) {
  const client = value?.installed;
  if (!client || !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client.client_id) ||
      typeof client.client_secret !== "string" || !client.client_secret) {
    throw new Error("请选择 Google Cloud 下载的「桌面应用」客户端 JSON。");
  }
  return { client_id: client.client_id, client_secret: client.client_secret };
}

async function exchange(request, fields) {
  const response = await request({ url: TOKEN_URL, method: "POST", throw: false,
    contentType: "application/x-www-form-urlencoded", body: new URLSearchParams(fields).toString() });
  if (response.status !== 200) {
    if (response.json?.error === "invalid_grant") throw new Error("授权已失效，请重新连接 Google 日历。");
    throw new Error("Google 授权失败，请检查网络、客户端登记和测试用户设置。");
  }
  return response.json;
}

function authorize({ client, request, openBrowser, signal }) {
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
      res.end("请返回 Obsidian 查看 Google 日历连接结果。");
      try {
        const code = url.searchParams.get("code");
        if (!code) throw new Error("Google 日历授权已取消。");
        const tokens = await exchange(request, { ...client, grant_type: "authorization_code",
          code, redirect_uri: redirect, code_verifier: verifier });
        if (!tokens.refresh_token || !tokens.access_token || !tokens.scope?.split(" ").includes(SCOPE)) {
          throw new Error("未获得日程读写授权，请重新连接。");
        }
        finish(null, tokens);
      } catch (error) { finish(error); }
    });
    const cancel = () => finish(new Error("Google 授权已取消。"));
    const timer = setTimeout(() => finish(new Error("Google 登录超时，请重试。")), 180000);
    function finish(error, value) {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      server.close();
      if (error) reject(error); else resolve(value);
    }
    server.once("error", () => finish(new Error("无法打开本机 Google 授权回调，请检查网络权限。")));
    signal.addEventListener("abort", cancel, { once: true });
    server.listen(0, "127.0.0.1", async () => {
      redirect = "http://127.0.0.1:" + server.address().port + "/callback";
      const params = new URLSearchParams({ client_id: client.client_id, redirect_uri: redirect,
        response_type: "code", scope: SCOPE, access_type: "offline", prompt: "select_account consent",
        code_challenge_method: "S256", code_challenge: challenge, state });
      try { await openBrowser("https://accounts.google.com/o/oauth2/v2/auth?" + params); }
      catch { finish(new Error("无法打开系统浏览器，请重试。")); }
    });
  });
}

module.exports = { parseClient, exchange, authorize };
