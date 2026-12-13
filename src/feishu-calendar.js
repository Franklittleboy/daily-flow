const { CalendarSync, eventFor } = require("./google-calendar");
const { FeishuLinks } = require("./feishu-links");

const SCOPES = ["calendar:calendar:read", "calendar:calendar.event:create",
  "calendar:calendar.event:update", "calendar:calendar.event:delete"];
const CALDAV_SCOPE = "calendar:settings.caldav:create";
const CALDAV_HINT = "请在飞书开放平台开通用户身份权限 " + CALDAV_SCOPE + "，发布版本后重试。";

function responseBody(response) {
  try { return response.json || {}; }
  catch { return {}; }
}

const FEISHU = {
  name: "飞书", host: "127.0.0.1", port: 47653,
  authorization: "https://accounts.feishu.cn/open-apis/authen/v1/authorize",
  // Feishu v3 can reject S256 authorization codes with 20049. It accepts v2 refresh tokens.
  jsonCodeEndpoint: "https://open.feishu.cn/open-apis/authen/v2/oauth/token",
  token: "https://accounts.feishu.cn/oauth/v3/token",
  scope: [...SCOPES, "offline_access"].join(" "), options: { prompt: "consent" },
  tokenExpired(response) {
    return [99991663, 99991668, 99991677].includes(responseBody(response).code);
  },
  checkTokens(response) {
    const tokens = responseBody(response);
    if (tokens.code === 20049) {
      throw new Error("飞书登录安全校验（PKCE）失败（20049）。请关闭旧授权页，在 DailyFlow 重新点击「登录飞书」。");
    }
    if (tokens.code === 20002 || tokens.error === "invalid_client") {
      throw new Error("飞书应用凭证无效，请核对 App ID 和 App Secret。");
    }
    if (response.status !== 200 || tokens.code !== 0 || !tokens.access_token || !(tokens.expires_in > 0)) {
      throw new Error("飞书授权失败（" + (tokens.code || response.status) + "），请检查应用发布状态并重新连接。");
    }
    if (!tokens.refresh_token) throw new Error("请开通飞书 offline_access 权限并发布版本后重新连接。");
    const granted = new Set(tokens.scope?.split(" "));
    const missing = SCOPES.filter(scope => !granted.has(scope));
    if (missing.length) throw new Error("请开通飞书用户身份权限并重新授权：" + missing.join("、"));
    return tokens;
  }
};

// A task retains its original zone even when opened on a computer in another zone.
function timestamp({ dateTime, timeZone }) {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const target = Date.parse(dateTime + "Z");
  let instant = target;
  for (let attempt = 0; attempt < 3; attempt++) {
    const parts = Object.fromEntries(format.formatToParts(instant).map(part => [part.type, part.value]));
    const local = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
    if (local === target) return instant / 1000;
    instant += target - local;
  }
  throw new Error("待办时间落在夏令时跳过的时段，请调整时间。");
}

function feishuEvent(event) {
  const timezone = event.start.timeZone;
  const start = timestamp(event.start);
  const duration = Date.parse(event.end.dateTime + "Z") - Date.parse(event.start.dateTime + "Z");
  const end = duration === 60000 ? start + 60 : timestamp(event.end);
  return {
    summary: event.summary,
    start_time: { timestamp: String(start), timezone },
    end_time: { timestamp: String(end), timezone },
    reminders: [{ minutes: 5 }]
  };
}

class FeishuCalendar extends CalendarSync {
  constructor(plugin, request) {
    super(plugin, request, FEISHU, "https://open.feishu.cn/open-apis/calendar/v4");
  }

  get redirect() { return "http://" + FEISHU.host + ":" + FEISHU.port + "/callback"; }

  parseClient({ appId, secret }) {
    if (!/^cli_[a-zA-Z0-9]+$/.test(appId.trim()) || !secret.trim()) {
      throw new Error("请从飞书「凭证与基础信息」填写 App ID 和 App Secret。");
    }
    return { client_id: appId.trim(), client_secret: secret.trim() };
  }

  result(response) {
    const { code, data } = responseBody(response);
    if (response.status === 200 && code === 0 && data) return data;
    if (Number(code) === 193003) throw new Error("飞书日程已删除（193003），请稍后重试。");
    const hint = response.status === 403 || code === 99991672
      ? "请检查用户身份权限及应用版本是否已发布。" : "请检查网络和日历授权后重试。";
    throw new Error("飞书日历请求失败（" + (code || response.status) + "），" + hint);
  }

  cacheToken(tokens) {
    super.cacheToken(tokens);
    this.canGenerateCalDav = tokens.scope.split(" ").includes(CALDAV_SCOPE);
  }

  primaryId(response) {
    const primary = this.result(response).calendars?.find(item => item.calendar?.type === "primary")?.calendar;
    if (!primary?.calendar_id || primary.is_deleted) throw new Error("未找到可用的飞书主日历，请检查登录账号。");
    return primary.calendar_id;
  }

  sync() {
    // A refresh token is single-use. Queue task changes during the extra authorization.
    if (this.generatingCalDav) {
      this.pending = true;
      return;
    }
    return super.sync();
  }

  async generateCalDav() {
    if (this.login || this.running) throw new Error("请等待当前日历操作结束。");
    if (!this.read("connected") || !this.enabled) throw new Error("请先连接并启用飞书日历。");
    this.generatingCalDav = true;
    this.login = new AbortController();
    try {
      const current = this.primaryId(await this.call("POST", "/calendars/primary", {}));
      if (this.closed || !this.enabled) throw new Error("日历同步已暂停");
      if (!this.canGenerateCalDav) {
        const { client } = await this.secrets();
        const tokens = await this.authorizeClient(client, { ...FEISHU, scope: FEISHU.scope + " " + CALDAV_SCOPE });
        if (!tokens.scope.split(" ").includes(CALDAV_SCOPE)) throw new Error(CALDAV_HINT);
        const verified = await this.request({ url: this.endpoint + "/calendars/primary", method: "POST", throw: false,
          headers: { Authorization: "Bearer " + tokens.access_token }, contentType: "application/json", body: "{}" });
        if (this.primaryId(verified) !== current) throw new Error("请使用已连接飞书主日历的同一团队账号授权。");
        if (this.closed) throw new Error("日历授权已取消。");
        await this.saveSecrets({ client, refresh_token: tokens.refresh_token });
        this.cacheToken(tokens);
      }
      const response = await this.call("POST", "/settings/generate_caldav_conf", { device_name: "iPhone" });
      if (response.status === 403 || responseBody(response).code === 99991672) throw new Error(CALDAV_HINT);
      const data = this.result(response);
      if (![data.server_address, data.user_name, data.password].every(value => typeof value === "string" && value.trim())) {
        throw new Error("飞书返回的 CalDAV 配置不完整，请重试。");
      }
      return data;
    } finally {
      this.login = null;
      this.generatingCalDav = false;
      if (this.pending) this.sync();
    }
  }

  async drain() {
    if (!this.token || Date.now() >= this.expires || this.ledgerKey === "events") {
      const id = this.primaryId(await this.call("POST", "/calendars/primary", {}));
      const adapter = this.plugin.app.vault?.adapter;
      if (adapter) this.links = await FeishuLinks.open(adapter, (await this.secrets()).client, id);
      this.path = "/calendars/" + encodeURIComponent(id) + "/events";
      this.ledgerKey = "events-" + id;
      this.ledger = this.read(this.ledgerKey) || {};
    }
    if (this.links && !this.closed && this.enabled) {
      await this.links.reconcile(this.ledger, this.plugin.data.tasks, value => this.hash(value), this.plugin.store);
    }
    await super.drain();
  }

  async send(id, taskId, event) {
    try {
      if (this.links) this.ledger[id] = await this.links.beforeChange(id, this.ledger[id]);
      const entry = this.ledger[id];
      await this.sendEvent(id, entry, event);
      if (!event) await this.links?.remove(id);
      else if (entry.eventId) await this.links?.save(id, entry);
    } catch (error) {
      const title = event?.summary || this.plugin.data.tasks.find(task => task.id === taskId)?.title;
      throw new Error((title ? "「" + title + "」" : "已删除的待办") + " · " + error.message);
    }
  }

  async sendEvent(id, entry, event) {
    const body = event && feishuEvent(event);
    // Replay an interrupted create with its original key before applying a later edit or deletion.
    if (entry.pendingCreate) {
      const original = await this.decrypt(entry.pendingCreate);
      if (!await this.create(id, entry, original)) return this.recover(id, entry, event);
      if (JSON.stringify(original) === JSON.stringify(body)) return;
    }
    if (entry.eventId) {
      const path = this.path + "/" + encodeURIComponent(entry.eventId);
      const response = await this.call(event ? "PATCH" : "DELETE", path, body);
      if (![193001, 193003].includes(Number(responseBody(response).code))) {
        this.result(response);
        return;
      }
      return this.recover(id, entry, event);
    }
    if (!event) return;
    entry.pendingCreate = await this.encrypt(body);
    this.write(this.ledgerKey, this.ledger);
    if (!await this.create(id, entry, body)) await this.recover(id, entry, event);
  }

  async recover(id, entry, event) {
    if (!event) return;
    const task = this.plugin.data.tasks.find(item => item.id === entry.taskId);
    if (!task?.schedule || !task.dueDate || task.completed || task.kind === "note" ||
        await this.hash(task.id + "/" + task.schedule.key) !== id) return;
    if (entry.eventId) await this.retireKey(id, entry);
    const body = feishuEvent(eventFor(task));
    entry.pendingCreate = await this.encrypt(body);
    this.write(this.ledgerKey, this.ledger);
    if (!await this.create(id, entry, body)) {
      throw new Error("飞书日程已删除（193003），本次未能重建，请稍后重试。");
    }
  }

  async retireKey(id, entry) {
    // Devices seeing a deleted event via PATCH or POST must pick the same next key.
    entry.createKey = await this.hash("feishu-recreate/" + (entry.createKey || id));
    if (entry.eventId) entry.replaces = entry.eventId;
    delete entry.eventId;
    delete entry.pendingCreate;
    this.write(this.ledgerKey, this.ledger);
  }

  async create(id, entry, body) {
    const response = await this.call("POST", this.path + "?idempotency_key=" + (entry.createKey || id),
      { ...body, vchat: { vc_type: "no_meeting" } });
    if (Number(responseBody(response).code) === 193003) {
      await this.retireKey(id, entry);
      return false;
    }
    if (response.status >= 400 && response.status < 500) {
      delete entry.pendingCreate;
      this.write(this.ledgerKey, this.ledger);
    }
    const created = this.result(response);
    if (!created.event?.event_id) throw new Error("飞书未返回日程 ID，将自动重试。");
    entry.eventId = created.event.event_id;
    delete entry.pendingCreate;
    this.write(this.ledgerKey, this.ledger);
    return true;
  }
}

module.exports = { FeishuCalendar };
