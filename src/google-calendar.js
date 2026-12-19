const { OutlookReminders } = require("./outlook-reminders");
const { authorize, exchange, parseClient, GOOGLE, OUTLOOK } = require("./google-calendar-auth");

const EVENTS = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

function eventFor(task) {
  const { start, end, zone } = task.schedule;
  const begin = task.dueDate + "T" + start + ":00";
  const finish = end ? task.dueDate + "T" + end + ":00"
    : new Date(Date.parse(begin + "Z") + 60000).toISOString().slice(0, 19);
  return { summary: task.title, start: { dateTime: begin, timeZone: zone },
    end: { dateTime: finish, timeZone: zone },
    reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 5 }] },
    extendedProperties: { private: { dailyFlowTask: task.id } } };
}

class CalendarSync {
  constructor(plugin, request, provider, endpoint) {
    this.provider = provider;
    this.endpoint = endpoint;
    this.plugin = plugin;
    this.request = request;
    this.status = "";
    this.ledgerKey = "events";
    this.ledger = this.read(this.ledgerKey) || {};
  }

  read(key) { return this.plugin.app.loadLocalStorage("daily-flow-" + this.provider.name.toLowerCase() + "-" + key); }
  write(key, value) { this.plugin.app.saveLocalStorage("daily-flow-" + this.provider.name.toLowerCase() + "-" + key, value); }

  get enabled() { return !this.read("paused"); }
  setEnabled(enabled) {
    this.write("paused", !enabled);
    if (enabled) return this.sync();
    this.pending = false;
  }

  get storage() {
    const electron = window.require("electron");
    const safe = (window.electron?.remote || electron.remote)?.safeStorage || electron.safeStorage;
    if (!safe?.isEncryptionAvailable()) throw new Error("当前桌面环境无法安全存储日历授权，请检查 Obsidian 桌面版本。");
    return safe;
  }
  decrypt(value) { return JSON.parse(this.storage.decryptString(Buffer.from(value, "base64"))); }
  encrypt(value) { return Buffer.from(this.storage.encryptString(JSON.stringify(value))).toString("base64"); }
  secrets() {
    const encrypted = this.read("auth");
    return encrypted ? this.decrypt(encrypted) : {};
  }
  saveSecrets(value) { this.write("auth", this.encrypt(value)); }
  importClient(json) {
    const client = this.parseClient(json);
    if (this.read("connected") || this.login) throw new Error("请先断开当前授权，再导入客户端。");
    this.saveSecrets({ client });
    this.write("configured", true);
  }
  authorizeClient(client, provider = this.provider) {
    return authorize({ client, provider, request: this.request, signal: this.login.signal,
      openBrowser: url => (window.electron?.shell || window.require("electron").shell).openExternal(url) });
  }
  async connect() {
    if (this.login || this.running) throw new Error("请等待当前操作结束。");
    this.login = new AbortController();
    try {
      const { client = this.defaultClient } = await this.secrets();
      if (!client) throw new Error("请先配置 " + this.provider.name + " 客户端。");
      const tokens = await this.authorizeClient(client);
      if (this.closed) return;
      await this.saveSecrets({ client, refresh_token: tokens.refresh_token });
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
    const { client, refresh_token } = await this.secrets();
    if (refresh_token && this.provider === GOOGLE) {
      const result = await this.request({ url: "https://oauth2.googleapis.com/revoke", method: "POST",
        contentType: "application/x-www-form-urlencoded", body: new URLSearchParams({ token: refresh_token }).toString(), throw: false });
      if (![200, 400].includes(result.status)) throw new Error("撤销授权失败，请检查网络后重试。");
    }
    await this.saveSecrets({ client });
    this.write("connected", false);
    // Account-specific event IDs are needed again when reconnecting the same calendar.
    this.ledgerKey = "events";
    this.ledger = {};
    this.write(this.ledgerKey, this.ledger);
    this.token = this.status = "";
  }
  close() {
    this.closed = true;
    this.login?.abort();
  }
  async call(method, path, body, headers = {}, endpoint = this.endpoint) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (this.closed || !this.enabled) throw new Error("日历同步已暂停");
      if (!this.token || Date.now() >= this.expires) {
        const { client, refresh_token } = await this.secrets();
        const tokens = await exchange(this.request, { ...client, refresh_token, grant_type: "refresh_token" }, this.provider);
        if (tokens.refresh_token && tokens.refresh_token !== refresh_token) await this.saveSecrets({ client, refresh_token: tokens.refresh_token });
        this.cacheToken(tokens);
      }
      if (this.closed || !this.enabled) throw new Error("日历同步已暂停");
      const response = await this.request({ url: endpoint + path, method, throw: false,
        headers: { Authorization: "Bearer " + this.token, ...headers },
        ...(body ? { contentType: "application/json", body: JSON.stringify(body) } : {}) });
      if (attempt === 1 || (response.status !== 401 && !this.provider.tokenExpired?.(response))) return response;
      this.token = "";
    }
  }
  check(response) {
    if (response.status < 200 || response.status >= 300) {
      throw new Error(this.provider.name + " 日历返回 " + response.status + "，请检查网络、日历授权及 API 设置，稍后重试。");
    }
  }
  sync() {
    if (this.closed || !this.enabled || !this.read("connected")) return;
    this.pending = true;
    if (!this.running) this.running = this.drain().catch(error => {
      this.status = "待同步 · " + (error.message || "请检查网络");
    }).finally(() => { this.running = null; });
    return this.running;
  }
  hash(value) {
    return window.require("node:crypto").createHash("sha256").update(value).digest("hex");
  }
  async drain() {
    while (this.pending && !this.closed) {
      this.pending = false;
      const desired = new Set();
      const errors = [];
      const managed = this.reminders?.state?.active ? await this.reminders.reconcile(errors) : null;
      if (managed && this.pending) continue;
      for (const task of this.plugin.data.tasks) {
        if (this.closed || !this.enabled) return;
        if (!task.schedule || !task.dueDate || task.completed || task.kind === "note") continue;
        const id = await this.hash(task.id + "/" + task.schedule.key);
        if (managed?.has(id)) continue;
        desired.add(id);
        // In task mode keep an existing alarm until its replacement is verified.
        // A retry must never publish a second alarm as a calendar event.
        if (managed) continue;
        const event = eventFor(task);
        const signature = await this.hash(JSON.stringify(event));
        if (this.ledger[id]?.signature === signature) continue;
        this.ledger[id] ??= { taskId: task.id };
        delete this.ledger[id].signature;
        this.write(this.ledgerKey, this.ledger);
        try {
          await this.send(id, task.id, event);
          this.ledger[id].signature = signature;
          this.write(this.ledgerKey, this.ledger);
        } catch (error) { errors.push(error.message); }
      }
      for (const [id, entry] of Object.entries(this.ledger)) {
        if (this.closed || !this.enabled) return;
        if (desired.has(id)) continue;
        // A task file may still be in transit. Only an explicit deletion can remove a missing task's event.
        if (this.plugin.store && !this.plugin.store.hasTaskRecord(entry.taskId)) continue;
        try {
          await this.send(id, entry.taskId, null);
          delete this.ledger[id];
          this.write(this.ledgerKey, this.ledger);
        } catch (error) { errors.push(error.message); }
      }
      if (errors.length) {
        this.status = errors.length + " 项待同步 · " + errors[0];
        continue;
      }
      this.status = this.reminders?.state?.active ? "已同步到微软待办" : "已同步到主日历";
    }
  }
}
class GoogleCalendar extends CalendarSync {
  constructor(plugin, request, defaultClient) {
    super(plugin, request, GOOGLE, EVENTS);
    this.defaultClient = defaultClient;
  }
  parseClient(json) { return parseClient(json); }
  check(response) {
    if (response.status !== 400) return super.check(response);
    let error;
    try { error = response.json?.error; } catch { /* Google may return a non-JSON response. */ }
    const detail = error?.errors?.[0];
    const message = detail?.message || error?.message;
    const description = [detail?.reason, message]
      .filter(value => typeof value === "string" && value.trim())
      .join(" · ").replace(/\s+/g, " ").slice(0, 200);
    throw new Error("Google 日历拒绝了请求（400）" + (description ? " · " + description : "。"));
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
}

const OUTLOOK_KEY = "String {54e51f27-48cc-4b79-b2b2-851f386c6289} Name DailyFlowEvent";

class OutlookCalendar extends CalendarSync {
  constructor(plugin, request) {
    super(plugin, request, OUTLOOK, "https://graph.microsoft.com/v1.0/me/calendar/events");
    this.reminders = new OutlookReminders(this);
    this.defaultClient = { client_id: "3b60e53f-f8a1-46ae-9bb2-e6eb9a10fddb" };
  }
  async connect() {
    if (this.login || this.running || this.upgrading) throw new Error("请等待当前同步结束后再开启。");
    const connected = this.read("connected");
    if (connected && this.reminders.state?.active) return;
    if (connected && !this.enabled) throw new Error("请先恢复 Outlook 同步。");
    this.login = new AbortController();
    this.upgrading = true;
    try {
      const { client = this.defaultClient } = await this.secrets();
      const endpoint = "https://graph.microsoft.com/v1.0/me/calendar";
      let original;
      if (connected) {
        original = await this.call("GET", "?$select=id", null, {}, endpoint);
        this.check(original);
      }
      const provider = { ...OUTLOOK, scope: OUTLOOK.scope + " https://graph.microsoft.com/Tasks.ReadWrite" };
      const tokens = await this.authorizeClient(client, provider);
      const grants = tokens.scope?.split(" ").map(value => value.replace("https://graph.microsoft.com/", "")) || [];
      if (!grants.includes("Tasks.ReadWrite") || !grants.includes(OUTLOOK.grant)) {
        throw new Error("请为同一微软账号授予 Tasks.ReadWrite 和 Calendars.ReadWrite 权限。");
      }
      if (connected) {
        const selected = await this.request({ url: endpoint + "?$select=id", method: "GET", throw: false,
          headers: { Authorization: "Bearer " + tokens.access_token } });
        this.check(selected);
        if (!original.json?.id || selected.json?.id !== original.json.id) {
          throw new Error("请选择当前 Outlook 主日历使用的同一个账号。原授权未更改。");
        }
      }
      if (this.closed || this.login.signal.aborted || (connected && !this.enabled)) return;
      const previousAuth = this.read("auth");
      const paused = this.read("paused");
      await this.saveSecrets({ client, refresh_token: tokens.refresh_token });
      this.cacheToken(tokens);
      try {
        if (paused) this.write("paused", false);
        // Resolve the list before the first sync can create calendar events.
        await this.reminders.enable();
      } catch (error) {
        this.token = "";
        this.write("auth", previousAuth ?? null);
        if (paused) this.write("paused", true);
        throw error;
      }
      if (!connected) {
        this.reminders.resourceKeys.clear();
        this.reminders.cursor = null;
      }
      this.write("connected", true);
      this.pending = true;
    } finally {
      this.login = null;
      this.upgrading = false;
      if (this.pending) await this.sync();
    }
  }

  sync() {
    if (!this.upgrading) return super.sync();
    this.pending = true;
  }

  parseClient(value) {
    const id = String(value).trim();
    if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error("请填写 Microsoft Entra 应用注册中的应用程序（客户端）ID。");
    return { client_id: id };
  }
  async send(id, taskId, event) {
    const filter = `singleValueExtendedProperties/any(p:p/id eq '${OUTLOOK_KEY}' and p/value eq '${id}')`;
    const query = new URLSearchParams({ "$filter": filter, "$select": "id,changeKey", "$top": "2" });
    const found = await this.call("GET", "?" + query);
    this.check(found);
    const matches = found.json.value;
    if (matches.length > 1) throw new Error("找到重复的 Outlook 日程，请检查主日历。");
    const remote = matches[0];
    if (!event && !remote) return;
    const path = remote ? "/" + encodeURIComponent(remote.id) : "";
    const headers = remote?.["@odata.etag"] ? { "If-Match": remote["@odata.etag"] } : {};
    if (!event) {
      this.check(await this.call("DELETE", path, null, headers));
      return;
    }
    const body = { subject: event.summary, start: event.start, end: event.end,
      isReminderOn: true, reminderMinutesBeforeStart: 5 };
    if (!remote) {
      if ((await this.reminders.accountMode()).listKey) {
        throw new Error("此账号已使用微软待办。请在本机点「登录微软账号」。");
      }
      body.transactionId = id;
      body.singleValueExtendedProperties = [{ id: OUTLOOK_KEY, value: id }];
    }
    this.check(await this.call(remote ? "PATCH" : "POST", path, body, headers));
  }
}
module.exports = { CalendarSync, GoogleCalendar, OutlookCalendar, eventFor };
