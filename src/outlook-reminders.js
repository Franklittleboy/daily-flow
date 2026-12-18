const core = require("./core");
const { timestamp } = require("./calendar-time");

const LISTS = "https://graph.microsoft.com/v1.0/me/todo/lists";
const CALENDAR = "https://graph.microsoft.com/v1.0/me/calendar";
const MODE_KEY = "String {54e51f27-48cc-4b79-b2b2-851f386c6289} Name DailyFlowReminders";
const WRITER = "io.github.franklittleboy.dailyflow.writer";
const MINUTE = 60000;
const taskPath = list => "/" + encodeURIComponent(list) + "/tasks";
const itemPath = (list, id) => taskPath(list) + "/" + encodeURIComponent(id);

function fields(title, start) {
  const alarm = new Date(timestamp(start) * 1000 - 5 * MINUTE);
  return { title, dueDateTime: start, isReminderOn: true,
    reminderDateTime: { dateTime: alarm.toISOString().slice(0, 19), timeZone: "UTC" } };
}

function graphTime(value) {
  if (!value?.dateTime || !value.timeZone) return NaN;
  const timeZone = value.timeZone === "China Standard Time" ? "Asia/Shanghai" : value.timeZone;
  try { return timestamp({ dateTime: value.dateTime.slice(0, 19), timeZone }) * 1000; }
  catch { return NaN; }
}

function verified(item, expected) {
  if (!item?.id || item.status === "completed" || !item.isReminderOn ||
      graphTime(item.reminderDateTime) !== graphTime(expected.reminderDateTime)) return false;
  const due = item.dueDateTime;
  const date = expected.dueDateTime.dateTime.slice(0, 10);
  if (due?.dateTime?.slice(0, 10) === date) return true;
  // A local midnight can be returned as the previous calendar day in UTC.
  const ms = graphTime(due);
  if (!Number.isFinite(ms)) return false;
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: expected.dueDateTime.timeZone,
    year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(ms);
  const local = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return local.year + "-" + local.month + "-" + local.day === date;
}

function editingTasks(plugin) {
  return plugin.changedPaths?.size ||
    globalThis.document?.activeElement?.closest(".daily-flow-root :is(input, textarea, [contenteditable=true])");
}

class OutlookReminders {
  constructor(calendar) {
    this.calendar = calendar;
    this.resourceKeys = new Map();
  }
  get state() { return this.calendar.read("reminders"); }
  save(state) { this.calendar.write("reminders", state); }

  async request(method, path, body, item) {
    const headers = item?.["@odata.etag"] ? { "If-Match": item["@odata.etag"] } : {};
    const response = await this.calendar.call(method, path, body, headers, LISTS);
    if (response.status === 403) throw new Error("无法读写微软待办，请检查 Tasks.ReadWrite 权限。");
    this.calendar.check(response);
    return response.status === 204 ? null : response.json;
  }

  async collection(path) {
    const rows = [];
    let next = path;
    const seen = new Set();
    do {
      if (seen.has(next)) throw new Error("微软待办分页重复，请稍后重试。");
      seen.add(next);
      const page = await this.request("GET", next);
      if (!Array.isArray(page?.value)) throw new Error("微软待办列表无效，请稍后重试。");
      rows.push(...page.value);
      const link = page["@odata.nextLink"];
      if (!link) break;
      if (typeof link !== "string" || !link.startsWith(LISTS + path.split("?")[0] + "?")) {
        throw new Error("微软待办分页地址异常，已停止同步。");
      }
      next = link.slice(LISTS.length);
    } while (next);
    return rows;
  }

  // Delta pages are hints only. The normal sync rechecks the list, binding and
  // current local task before accepting a completion. Keep cursors off disk.
  async pollCompletions() {
    const cal = this.calendar;
    if (this.polling || Date.now() < this.retryAfter || cal.closed || cal.running || cal.login ||
        cal.upgrading || !cal.enabled || !cal.read("connected") || !cal.token || Date.now() >= cal.expires) return;
    const state = this.state;
    if (!state?.active || !state.list || !state.links || editingTasks(cal.plugin)) return;
    const linked = new Set(Object.values(state.links).map(link => link.remote));
    if (!linked.size) return;
    const endpoint = LISTS + taskPath(state.list) + "/delta";
    const token = cal.token;
    this.polling = true;
    try {
      let url = this.cursor?.list === state.list ? this.cursor.url : endpoint + "?$select=id,status&$top=100";
      const seen = new Set();
      let changed = false;
      while (true) {
        if (seen.has(url)) throw new Error("微软待办增量分页重复");
        seen.add(url);
        // An optional read must not start a second token refresh alongside normal sync.
        const response = await cal.request({ url, method: "GET", throw: false,
          headers: { Authorization: "Bearer " + token } });
        if (cal.closed || !cal.enabled || token !== cal.token || !cal.read("connected") || cal.running) return;
        if (response.status === 429) {
          const seconds = Number(response.headers?.["retry-after"] || response.headers?.["Retry-After"]);
          this.retryAfter = Date.now() + Math.max(MINUTE, (seconds || 0) * 1000);
          return;
        }
        cal.check(response);
        const page = response.json;
        const next = page?.["@odata.nextLink"];
        const link = next || page?.["@odata.deltaLink"];
        if (!Array.isArray(page?.value) || typeof link !== "string" ||
            decodeURIComponent(link.split("?")[0]) !== decodeURIComponent(endpoint) || !link.includes("?")) {
          throw new Error("微软待办增量响应无效");
        }
        changed ||= page.value.some(row => row.status === "completed" && linked.has(row.id));
        // Use only the opaque query on our own Graph endpoint.
        url = endpoint + link.slice(link.indexOf("?"));
        if (!next) break;
      }
      if (changed) {
        if (editingTasks(cal.plugin)) return;
        await cal.sync();
      }
      this.cursor = { list: state.list, url };
    } catch {
      // A stale cursor or offline device must not disrupt the one-minute full sync.
      this.cursor = null;
      this.retryAfter = Date.now() + MINUTE;
    } finally {
      this.polling = false;
    }
  }

  async findList() {
    const lists = (await this.collection("")).filter(list => list.displayName === "DailyFlow");
    if (lists.length > 1 || lists[0]?.isShared) throw new Error("请确保只有一个名为 DailyFlow 的非共享微软待办列表。");
    return lists[0];
  }

  async recoverTrial() {
    const list = await this.findList();
    const rows = list?.id ? await this.collection(taskPath(list.id) + "?$top=100") : [];
    let latest;
    for (const row of rows) {
      const match = /^DailyFlow 提醒测试 · ((?:[01]\d|2[0-3]):[0-5]\d)$/.exec(row.title);
      if (!row.id || !match) continue;
      // Completed items can lose their alarm. The old test started 10–11 minutes after creation.
      let start = graphTime(row.reminderDateTime) + 5 * MINUTE;
      if (!Number.isFinite(start) || new Date(start).toTimeString().slice(0, 5) !== match[1]) {
        const created = Date.parse(row.createdDateTime);
        if (!Number.isFinite(created)) continue;
        const nearby = created + 10 * MINUTE;
        start = new Date(core.formatLocalDate(new Date(nearby)) + "T" + match[1] + ":00").getTime();
        // Pick the nearest local date for tests straddling midnight.
        const day = 24 * 60 * MINUTE;
        start += Math.round((nearby - start) / day) * day;
        if (!Number.isFinite(start) || Math.abs(start - nearby) > 5 * MINUTE) continue;
      }
      if (!latest || start > latest.start) latest = { list: list.id, trial: row.id, start };
    }
    if (!latest) throw new Error("未找到匹配的测试项。请确认 Outlook 账号和 DailyFlow 列表，稍后再试。");
    this.save(latest);
  }

  async createTrial() {
    if ((await this.accountMode()).listKey) throw new Error("此账号已启用可勾选待办，请点「加入已有同步」。");
    const list = await this.findList() || await this.request("POST", "", { displayName: "DailyFlow" });
    if (!list?.id) throw new Error("未能创建 DailyFlow 待办列表。");
    const start = new Date((Math.ceil(Date.now() / MINUTE) + 10) * MINUTE);
    const clock = start.toTimeString().slice(0, 5);
    const body = fields("DailyFlow 提醒测试 · " + clock, {
      dateTime: core.formatLocalDate(start) + "T" + clock + ":00", timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
    });
    const trial = await this.request("POST", taskPath(list.id), body);
    // The create response can be partial. Keep the id so the user can check the actual phone result.
    if (!trial?.id) throw new Error("未收到测试项编号。若手机已收到提醒，请点「找回测试项」。");
    this.save({ list: list.id, trial: trial.id, start: start.getTime() });
  }

  async checkTrial() {
    const state = this.state;
    if (!state?.trial || state.active) return;
    const item = await this.request("GET", itemPath(state.list, state.trial));
    if (item?.id !== state.trial || item.status !== "completed") {
      throw new Error("还没收到测试勾选。请在苹果日历勾选后稍等，再检查回传。");
    }
    const completed = item.completedDateTime;
    const checkedAt = completed?.dateTime && completed.timeZone === "UTC"
      ? Date.parse(completed.dateTime.slice(0, 19) + "Z") : Date.now();
    if (Math.min(checkedAt, Date.now()) < state.start - 5 * MINUTE) throw new Error("尚未到预计提醒时间，请重新测试并等到提醒响起再勾选。");
    this.save({ ...state, checked: true });
  }

  // This flag is readable with calendar-only consent, before a second device
  // has requested Tasks.ReadWrite. It contains no task content or credentials.
  async accountMode() {
    const query = new URLSearchParams({ "$select": "id",
      "$expand": "singleValueExtendedProperties($filter=id eq '" + MODE_KEY + "')" });
    const response = await this.calendar.call("GET", "?" + query, null, {}, CALENDAR);
    this.calendar.check(response);
    const { id, singleValueExtendedProperties = [] } = response.json;
    if (!id) throw new Error("无法确认 Outlook 主日历。");
    return { id, listKey: singleValueExtendedProperties.find(prop => prop.id?.toLowerCase() === MODE_KEY.toLowerCase())?.value };
  }

  async publishMode(list) {
    const target = await this.findList();
    if (target?.id !== list) throw new Error("请检查已通过测试的 DailyFlow 列表是否仍在此账号中。");
    const listKey = await this.calendar.hash(list);
    const mode = await this.accountMode();
    if (!mode.listKey) {
      // Check that the account supports coordination before replacing any old reminders.
      const probe = await this.claim(list);
      await probe.release();
      const response = await this.calendar.call("PATCH", "/" + encodeURIComponent(mode.id),
        { singleValueExtendedProperties: [{ id: MODE_KEY, value: listKey }] }, {}, CALENDAR + "s");
      this.calendar.check(response);
      if ((await this.accountMode()).listKey === listKey) return;
    } else if (mode.listKey === listKey) return;
    throw new Error("无法确认账号的 DailyFlow 列表，保留原日程。");
  }

  async join() {
    const mode = await this.accountMode();
    const list = await this.findList();
    if (!list?.id || await this.calendar.hash(list.id) !== mode.listKey) {
      throw new Error("未找到已启用的 DailyFlow 列表，请核对微软账号。");
    }
    this.save({ ...this.state, active: true, list: list.id, links: {}, multi: true });
  }

  async activate() {
    const state = this.state;
    if (!state?.checked || state.active || !this.calendar.enabled || !this.calendar.read("connected") || this.calendar.login || this.calendar.running || this.calendar.upgrading) {
      throw new Error("请先完成提醒测试，等待同步结束后再切换。");
    }
    this.calendar.upgrading = true;
    try {
      await this.publishMode(state.list);
      this.save({ ...state, active: true, links: {}, multi: true });
    } finally {
      this.calendar.upgrading = false;
      await this.calendar.sync();
    }
  }

  // To Do doesn't take an event transactionId. Compete for one named extension
  // on the private list, then re-read the task index before creating anything.
  async claim(list) {
    const path = "/" + encodeURIComponent(list) + "/extensions";
    const owner = crypto.randomUUID();
    const expires = Date.now() + 90000;
    const read = async () => {
      const res = await this.calendar.call("GET", path + "/" + WRITER, null, {}, LISTS);
      if (res.status === 404) return null;
      this.calendar.check(res);
      return res.json;
    };
    const release = async token => {
      const current = await read();
      if (current?.owner === token) await this.request("DELETE", path + "/" + WRITER, null, current);
    };
    const existing = await read();
    if (existing) {
      if (existing.owner && Number(existing.expires) < Date.now()) await release(existing.owner);
      throw new Error("其他设备正在同步，稍后自动重试。");
    }
    const result = await this.calendar.call("POST", path, { "@odata.type": "microsoft.graph.openTypeExtension",
      extensionName: WRITER, owner, expires: String(expires) }, {}, LISTS);
    const current = await read();
    if (current?.owner === owner) return {
      valid: async () => Date.now() + 10000 < expires && (await read())?.owner === owner,
      release: () => release(owner)
    };
    if (!current) this.calendar.check(result);
    throw new Error("其他设备正在同步或写入尚未确认，稍后自动重试。");
  }

  async index(state, scheduled) {
    const rows = await this.collection(taskPath(state.list) + "?$top=100");
    const byId = new Map(rows.map(row => [row.id, row]));
    const byKey = new Map();
    const known = new Map(Object.entries(state.links).map(([id, link]) => [link.remote, id]));
    const missing = [...scheduled.keys()].some(id => !state.links[id]);
    for (const id of this.resourceKeys.keys()) {
      if (!byId.has(id)) this.resourceKeys.delete(id);
    }
    for (const row of rows) {
      if (row.id === state.trial) continue;
      let key = known.get(row.id);
      if (!key && missing) {
        key = this.resourceKeys.get(row.id);
        if (!key) {
          const refs = row.linkedResources?.length ? row.linkedResources :
            await this.collection(itemPath(state.list, row.id) + "/linkedResources");
          key = refs.find(ref => ref.applicationName === "DailyFlow")?.externalId;
          if (key) this.resourceKeys.set(row.id, key);
        }
      }
      if (!key || !scheduled.has(key)) continue;
      if (byKey.has(key)) throw new Error("存在重复的 DailyFlow 微软待办，请检查列表。");
      byKey.set(key, row);
    }
    return { byKey, byId };
  }

  async reconcile(errors) {
    const state = this.state;
    if (!state?.active) return;
    const { plugin } = this.calendar;
    const managed = new Set();
    const tasks = new Map(plugin.data.tasks.map(task => [task.id, task]));
    const scheduled = new Map();
    for (const task of tasks.values()) {
      if (task.kind === "note" || !task.schedule || !task.dueDate) continue;
      const id = await this.calendar.hash(task.id + "/" + task.schedule.key);
      scheduled.set(id, task);
    }
    let claim;
    let awaitingCreate = false;
    try {
      if (!state.multi) {
        await this.publishMode(state.list);
        state.multi = true;
        this.save(state);
      }
      if (!scheduled.size && !Object.keys(state.links).length) return managed;
      const path = taskPath(state.list);
      const list = await this.request("GET", "/" + encodeURIComponent(state.list));
      if (list?.id !== state.list || list.isShared) throw new Error("请检查 DailyFlow 微软待办列表是否存在或已共享。");
      let { byKey, byId } = await this.index(state, scheduled);
      if ([...scheduled].some(([id, task]) => !task.completed && !byKey.has(id) && !state.links[id])) {
        claim = await this.claim(state.list);
        ({ byKey, byId } = await this.index(state, scheduled));
      }
      for (const [id, task] of scheduled) {
        if (this.calendar.closed || !this.calendar.enabled || this.calendar.pending) return managed;
        const link = state.links[id];
        let remote = byKey.get(id);
        try {
          if (task.completed) {
            if (remote && remote.status !== "completed") {
              await this.request("PATCH", itemPath(state.list, remote.id), { status: "completed", isReminderOn: false }, remote);
            }
            if (link) {
              delete state.links[id];
              this.save(state);
            }
            continue;
          }
          if (remote?.status === "completed") {
            if (editingTasks(plugin)) continue;
            const current = plugin.data.tasks.find(t => t.id === task.id);
            if (current?.schedule?.key !== task.schedule.key || current.updatedAt !== task.updatedAt || current.completed) continue;
            const next = core.completeTask(plugin.data, task.id, true);
            const completed = graphTime(remote.completedDateTime);
            if (Number.isFinite(completed) && completed > Date.parse(current.updatedAt) && completed <= Date.now()) {
              next.tasks.find(t => t.id === task.id).updatedAt = new Date(completed).toISOString();
            }
            await plugin.setDesktopTaskData(next);
            delete state.links[id];
            this.save(state);
            continue;
          }
          const body = fields(task.title, { dateTime: task.dueDate + "T" + task.schedule.start + ":00", timeZone: task.schedule.zone });
          const signature = await this.calendar.hash(JSON.stringify(body));
          // A remote change must not be reverted by a device with a stale vault.
          if (remote && link?.verified && (link.signature === signature ||
              (!link.signature && link.updated === task.updatedAt))) {
            managed.add(id);
            continue;
          }

          if (!remote) {
            if (link) throw new Error("微软待办缺失，请检查是否移出 DailyFlow 列表。");
            if (!claim || !(await claim.valid())) throw new Error("等待其他设备同步，稍后自动重试。");
            // Keep the lease until expiry when a POST may have succeeded without a reply.
            awaitingCreate = true;
            remote = await this.request("POST", path, { ...body, linkedResources: [{
              applicationName: "DailyFlow", displayName: "DailyFlow", externalId: id, webUrl: "https://github.com/Franklittleboy/daily-flow"
            }] });
            if (remote?.id) awaitingCreate = false;
          } else if (remote.title !== task.title || !verified(remote, body)) {
            if ((remote.lastModifiedDateTime !== link?.modified && Date.parse(remote.lastModifiedDateTime) > Date.parse(task.updatedAt)) ||
                (!link && graphTime(body.reminderDateTime) <= Date.now() && !remote.isReminderOn)) {
              throw new Error("微软待办已有更新，请等待笔记库同步。");
            }
            remote = await this.request("PATCH", itemPath(state.list, remote.id), body, remote);
          }
          if (!remote?.id) throw new Error("微软未返回待办标识。");
          const ok = verified(remote, body);
          if (!link || link.signature !== signature || link.verified !== ok) {
            state.links[id] = { remote: remote.id, taskId: task.id, updated: task.updatedAt,
              signature, verified: ok, modified: remote.lastModifiedDateTime };
            this.save(state);
          }
          if (!ok) throw new Error("未能确认提前 5 分钟提醒，保留日历日程。");
          if (!link && !this.calendar.ledger[id]) {
            // The original Outlook event may have been published by a different device.
            this.calendar.ledger[id] = { taskId: task.id };
            this.calendar.write(this.calendar.ledgerKey, this.calendar.ledger);
          }
          managed.add(id);
        } catch (error) {
          errors.push(error.message);
          if (awaitingCreate) break;
        }
      }
      for (const [id, link] of Object.entries(state.links)) {
        if (scheduled.has(id) || this.calendar.pending) continue;
        const task = tasks.get(link.taskId);
        if (!task && !plugin.store?.hasTaskRecord(link.taskId)) continue;
        const remote = byId.get(link.remote);
        if (remote && remote.status !== "completed") {
          const target = itemPath(state.list, remote.id);
          if (task?.completed) await this.request("PATCH", target, { status: "completed" }, remote);
          else await this.request("DELETE", target, null, remote);
        }
        delete state.links[id];
        this.save(state);
      }
    } catch (error) { errors.push(error.message); }
    finally {
      if (claim && !awaitingCreate) {
        try { await claim.release(); }
        catch (error) { errors.push(error.message); }
      }
    }
    return managed;
  }
}

module.exports = { OutlookReminders };
