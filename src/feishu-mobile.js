const { FeishuCalendar } = require("./feishu-calendar");

const encoder = new TextEncoder();
const accounts = "https://accounts.feishu.cn";

// CryptoKeys are structured-cloned by IndexedDB. Only the random key name and
// ciphertext go in Obsidian's per-vault local storage, never in the vault.
async function deviceKey(name, create) {
  const key = create && await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("daily-flow-feishu", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("keys");
    open.onerror = open.onblocked = () => reject(new Error("无法打开本机密钥库"));
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("keys", create ? "readwrite" : "readonly");
        const store = tx.objectStore("keys");
        const op = create ? store.add(key, name) : store.get(name);
        tx.oncomplete = () => resolve(key || op.result);
        tx.onabort = () => reject(new Error("无法访问本机密钥库"));
      } catch (error) { reject(error); }
      finally { db.close(); }
    };
  });
}

function wait(ms, signal) {
  return new Promise(resolve => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

// Device authorization lets iOS suspend Obsidian while the user approves in the browser.
async function authorizeDevice(request, client, provider, signal, show, sleep = wait) {
  const check = () => {
    if (signal.aborted) throw new Error("飞书授权已取消。");
  };
  const post = async (url, fields, headers = {}) => {
    check();
    let timer;
    let cancel;
    try {
      const timeout = new Promise((_, reject) => {
        cancel = () => reject(new Error());
        timer = setTimeout(cancel, 30000);
        signal.addEventListener("abort", cancel, { once: true });
      });
      const response = await Promise.race([timeout, request({ url, method: "POST", throw: false, headers,
        contentType: "application/x-www-form-urlencoded", body: new URLSearchParams(fields).toString() })]);
      check();
      return { status: response.status, json: response.json };
    } catch {
      check();
      throw new Error("飞书授权请求失败，请检查网络后重新登录。");
    } finally {
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
    }
  };
  if (!/^[\x21-\x7e]+$/.test(client.client_secret)) throw new Error("请检查飞书 App Secret 是否填写正确。");
  const start = await post(accounts + "/oauth/v1/device_authorization",
    { client_id: client.client_id, scope: provider.scope },
    { Authorization: "Basic " + btoa(client.client_id + ":" + client.client_secret) });
  const data = start.json || {};
  if (start.status !== 200 || !data.device_code || !(data.expires_in > 0)) {
    const code = Number.isInteger(data.code) ? data.code : start.status;
    throw new Error("无法启动飞书设备授权（" + code + "），请检查自建应用凭证、用户权限和发布状态。");
  }
  let link;
  try { link = new URL(data.verification_uri_complete || data.verification_uri); }
  catch { throw new Error("飞书返回的授权地址无效，请重新登录。"); }
  if (link.origin !== accounts || link.username || link.password || link.pathname !== "/oauth/v1/device/verify" ||
      (!data.verification_uri_complete && !data.user_code)) throw new Error("飞书返回的授权地址无效，请重新登录。");
  const deadline = Date.now() + Math.min(data.expires_in, 900) * 1000;
  let delay = Math.max(1, Number(data.interval) || 5) * 1000;
  const close = show(link.href, data.user_code);
  try {
    while (Date.now() < deadline) {
      check();
      await sleep(Math.min(delay, deadline - Date.now()), signal);
      check();
      if (Date.now() >= deadline) break;
      const result = await post(provider.token, { ...client, device_code: data.device_code,
        grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
      const payload = result.json || {};
      if (payload.error === "authorization_pending") continue;
      if (payload.error === "slow_down" || result.status === 429) { delay += 5000; continue; }
      if (payload.error === "access_denied") throw new Error("飞书授权已拒绝，请重新登录。");
      if (["expired_token", "invalid_grant"].includes(payload.error)) break;
      if (payload.error === "invalid_client") throw new Error("飞书应用凭证无效，请核对 App ID 和 App Secret。");
      if (!payload.access_token && !payload.code) throw new Error("飞书授权未完成，请检查应用权限后重试。");
      return provider.checkTokens({ status: result.status, json: { code: 0, ...payload } });
    }
    throw new Error("飞书授权已超时，请重新登录。");
  } finally { close(); }
}

class MobileFeishuCalendar extends FeishuCalendar {
  constructor(plugin, request, show) {
    super(plugin, request);
    this.showAuthorization = show;
  }

  async hash(value) {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
    return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  }

  async key() {
    if (this.localKey) return this.localKey;
    try {
      const name = this.read("key-id");
      const id = name || Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-");
      const key = await deviceKey(id, !name);
      if (!key) throw new Error();
      if (!name) this.write("key-id", id);
      this.localKey = key;
      return key;
    } catch { throw new Error("无法使用本机加密存储，请检查系统和 Obsidian 版本。没有保存明文凭证。"); }
  }

  async encrypt(value) {
    const key = await this.key();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoder.encode(JSON.stringify(value)));
    return { iv: Array.from(iv), bytes: Array.from(new Uint8Array(bytes)) };
  }

  async decrypt(value) {
    try {
      const bytes = await crypto.subtle.decrypt({ name: "AES-GCM", iv: new Uint8Array(value.iv) },
        await this.key(), new Uint8Array(value.bytes));
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch { throw new Error("无法解密本机飞书数据，请断开后重新配置。"); }
  }

  async disconnect() {
    if (this.login || this.running) throw new Error("请等待当前日历操作结束。");
    this.write("connected", false);
    this.write("configured", false);
    this.write("auth", null);
    this.token = this.status = "";
    this.links = null;
    this.ledgerKey = "events";
    this.ledger = {};
  }

  async saveSecrets(value) {
    this.write("auth", await this.encrypt(value));
  }

  async importClient(input) {
    const client = this.parseClient(input);
    if (this.read("connected") || this.login) throw new Error("请先断开当前授权。");
    if (this.read("key-id") && !this.localKey) {
      try { await this.key(); }
      catch { this.write("key-id", null); }
    }
    await this.saveSecrets({ client });
    this.write("configured", true);
  }

  authorizeClient(client) {
    return authorizeDevice(this.request, client, this.provider, this.login.signal, this.showAuthorization);
  }
}

module.exports = { MobileFeishuCalendar, authorizeDevice };
