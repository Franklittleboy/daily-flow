const { authorize, exchange, parseClient } = require("./google-calendar-auth");

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

function eventFor(task) {
  const { start, end, zone } = task.schedule;
  const begin = task.dueDate + "T" + start + ":00";
  const finish = end ? task.dueDate + "T" + end + ":00"
    : new Date(Date.parse(begin + "Z") + 60000).toISOString().slice(0, 19);
  return { summary: task.title, start: { dateTime: begin, timeZone: zone },
    end: { dateTime: finish, timeZone: zone }, endTimeUnspecified: !end,
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 5 }] },
    extendedProperties: { private: { dailyFlowTask: task.id } } };
}

class GoogleCalendar {
  constructor(plugin, request) {
    this.plugin = plugin;
    this.request = request;
    this.status = "";
    this.ledger = this.read("events") || {};
  }

  read(key) { return this.plugin.app.loadLocalStorage("daily-flow-google-" + key); }
  write(key, value) { this.plugin.app.saveLocalStorage("daily-flow-google-" + key, value); }

  get storage() {
    const electron = window.require("electron");
    const safe = (window.electron?.remote || electron.remote)?.safeStorage || electron.safeStorage;
    if (!safe?.isEncryptionAvailable()) throw new Error("当前桌面环境无法安全存储 Google 授权，请检查 Obsidian 桌面版本。");
    return safe;
  }
  secrets() {
    const encrypted = this.read("auth");
    return encrypted ? JSON.parse(this.storage.decryptString(Buffer.from(encrypted, "base64"))) : {};
  }
  saveSecrets(value) {
    this.write("auth", Buffer.from(this.storage.encryptString(JSON.stringify(value))).toString("base64"));
  }
  importClient(json) {
    const client = parseClient(json);
    if (this.read("connected") || this.login) throw new Error("请先断开当前授权，再导入客户端。");
    this.saveSecrets({ client });
    this.write("configured", true);
  }
  async connect() {
    if (this.login || this.running) throw new Error("请等待当前操作结束。");
    const { client } = this.secrets();
    if (!client) throw new Error("请先导入 DailyFlow 的 Google 桌面客户端 JSON。");
    this.login = new AbortController();
    try {
      const tokens = await authorize({ client, request: this.request, signal: this.login.signal,
        openBrowser: url => (window.electron?.shell || window.require("electron").shell).openExternal(url) });
      if (this.closed) return;
      this.saveSecrets({ client, refresh_token: tokens.refresh_token });
      this.cacheToken(tokens);
      this.write("connected", true);
      await this.sync();
    } finally { this.login = null; }
  }
  cacheToken(tokens) {
    this.token = tokens.access_token;
    this.expires = Date.now() + (tokens.expires_in - 60) * 1000;
  }
  async disconnect() {
    if (this.login || this.running) throw new Error("请等待当前操作结束。");
    const { client, refresh_token } = this.secrets();
    if (refresh_token) {
      const result = await this.request({ url: "https://oauth2.googleapis.com/revoke", method: "POST",
        contentType: "application/x-www-form-urlencoded", body: new URLSearchParams({ token: refresh_token }).toString(), throw: false });
      if (![200, 400].includes(result.status)) throw new Error("撤销授权失败，请检查网络后重试。");
    }
    this.saveSecrets({ client });
    this.write("connected", false);
    this.ledger = {};
    this.write("events", this.ledger);
    this.token = this.status = "";
  }
  close() {
    this.closed = true;
    this.login?.abort();
  }
  async call(method, path, body, headers = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.closed) throw new Error("插件已关闭");
      if (!this.token || Date.now() >= this.expires) {
        const { client, refresh_token } = this.secrets();
        this.cacheToken(await exchange(this.request, { ...client, refresh_token, grant_type: "refresh_token" }));
      }
      const response = await this.request({ url: EVENTS + path, method, throw: false,
        headers: { Authorization: "Bearer " + this.token, ...headers },
        ...(body ? { contentType: "application/json", body: JSON.stringify(body) } : {}) });
      if (response.status !== 401 || attempt === 1) return response;
      this.token = "";
    }
  }
  check(response) {
    if (response.status < 200 || response.status >= 300) {
      throw new Error("Google 日历返回 " + response.status + "，请检查网络、授权及 Calendar API，稍后重试。");
    }
  }
  async send(id, taskId, event) {
    const path = "/" + id;
    const existing = await this.call("GET", path);
    if (existing.status === 404 || existing.status === 410 || (existing.status === 200 && existing.json.status === "cancelled")) {
      if (event) this.check(await this.call("POST", "", { id, ...event }));
      return;
    }
    this.check(existing);
    if (existing.json.extendedProperties?.private?.dailyFlowTask !== taskId) {
      throw new Error("日历事件的任务标识不匹配，已停止更新该事件。");
    }
    const headers = { "If-Match": existing.json.etag };
    this.check(await this.call(event ? "PATCH" : "DELETE", path, event, headers));
  }
  sync() {
    if (this.closed || !this.read("connected")) return;
    this.pending = true;
    if (!this.running) this.running = this.drain().catch(error => {
      this.status = "待同步 · " + (error.message || "请检查网络");
    }).finally(() => { this.running = null; });
    return this.running;
  }
  async drain() {
    const crypto = window.require("node:crypto");
    while (this.pending && !this.closed) {
      this.pending = false;
      const desired = new Set();
      const errors = [];
      const hash = value => crypto.createHash("sha256").update(value).digest("hex");
      for (const task of this.plugin.data.tasks) {
        if (this.closed) return;
        if (!task.schedule || !task.dueDate || task.completed || task.kind === "note") continue;
        const id = hash(task.id + "/" + task.schedule.key);
        desired.add(id);
        const event = eventFor(task);
        const signature = hash(JSON.stringify(event));
        if (this.ledger[id]?.signature === signature) continue;
        this.ledger[id] = { taskId: task.id };
        this.write("events", this.ledger);
        try {
          await this.send(id, task.id, event);
          this.ledger[id].signature = signature;
          this.write("events", this.ledger);
        } catch (error) { errors.push(error.message); }
      }
      for (const [id, entry] of Object.entries(this.ledger)) {
        if (this.closed) return;
        if (desired.has(id)) continue;
        try {
          await this.send(id, entry.taskId, null);
          delete this.ledger[id];
          this.write("events", this.ledger);
        } catch (error) { errors.push(error.message); }
      }
      if (errors.length) {
        this.status = errors.length + " 项待同步 · " + errors[0];
        continue;
      }
      this.status = "已同步到主日历";
    }
  }
}
module.exports = { GoogleCalendar, eventFor };
