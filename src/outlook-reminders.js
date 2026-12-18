const core = require("./core");
const { timestamp } = require("./calendar-time");

const LISTS = "https://graph.microsoft.com/v1.0/me/todo/lists";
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

class OutlookReminders {
  constructor(calendar) { this.calendar = calendar; }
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

  async activate() {
    const state = this.state;
    if (!state?.checked || state.active || !this.calendar.enabled || !this.calendar.read("connected") || this.calendar.login || this.calendar.running) {
      throw new Error("请先完成提醒测试，等待同步结束后再切换。");
    }
    this.save({ ...state, active: true, links: {} });
    await this.calendar.sync();
  }

  async reconcile(errors) {
    const state = this.state;
    if (!state?.active) return;
    const { plugin } = this.calendar;
    const managed = new Set();
    const tasks = new Map(plugin.data.tasks.map(task => [task.id, task]));
    const active = new Map();
    for (const task of tasks.values()) {
      if (task.kind === "note" || !task.schedule || !task.dueDate || task.completed) continue;
      const id = await this.calendar.hash(task.id + "/" + task.schedule.key);
      active.set(id, task);
      // An outage must not recreate an event for a task already switched to Reminders.
      if (state.links[id]?.verified && state.links[id].updated === task.updatedAt && !this.calendar.ledger[id]) managed.add(id);
    }
    if (!active.size && !Object.keys(state.links).length) return managed;
    try {
      const path = taskPath(state.list);
      const list = await this.request("GET", "/" + encodeURIComponent(state.list));
      if (list?.id !== state.list || list.isShared) throw new Error("请检查 DailyFlow 微软待办列表是否存在或已共享。");
      const rows = await this.collection(path + "?$top=100");
      const byId = new Map(rows.map(row => [row.id, row]));
      const byKey = new Map();
      const known = new Set(Object.values(state.links).map(link => link.remote));
      const recovering = [...active.keys()].some(id => !state.links[id]);
      for (const row of rows) {
        if (!recovering || row.id === state.trial || known.has(row.id) || row.status === "completed") continue;
        const refs = row.linkedResources || await this.collection(itemPath(state.list, row.id) + "/linkedResources");
        const key = refs.find(ref => ref.applicationName === "DailyFlow")?.externalId;
        if (!key || !active.has(key)) continue;
        if (byKey.has(key)) throw new Error("存在重复的 DailyFlow 微软待办，请检查列表。");
        byKey.set(key, row);
      }
      for (const [id, task] of active) {
        if (this.calendar.closed || !this.calendar.enabled || this.calendar.pending) return managed;
        const link = state.links[id];
        let remote = link ? byId.get(link.remote) : byKey.get(id);
        try {
          if (remote?.status === "completed") {
            if (plugin.changedPaths?.size || globalThis.document?.activeElement?.closest(".daily-flow-root :is(input, textarea, [contenteditable=true])")) continue;
            const current = plugin.data.tasks.find(t => t.id === task.id);
            if (current?.schedule?.key !== task.schedule.key || current.updatedAt !== task.updatedAt || current.completed) continue;
            await plugin.setDesktopTaskData(core.completeTask(plugin.data, task.id, true));
            delete state.links[id];
            this.save(state);
            continue;
          }
          const body = fields(task.title, { dateTime: task.dueDate + "T" + task.schedule.start + ":00", timeZone: task.schedule.zone });
          // Do not re-arm a notification that the phone has already delivered.
          if (remote && link?.verified && link.updated === task.updatedAt &&
              timestamp(body.reminderDateTime) * 1000 <= Date.now()) {
            managed.add(id);
            continue;
          }
          managed.delete(id);
          if (!remote) {
            if (link) throw new Error("微软待办缺失，请检查是否移出 DailyFlow 列表。");
            remote = await this.request("POST", path, { ...body, linkedResources: [{
              applicationName: "DailyFlow", displayName: "DailyFlow", externalId: id, webUrl: "https://github.com/Franklittleboy/daily-flow"
            }] });
          } else if (remote.title !== task.title || !verified(remote, body)) {
            remote = await this.request("PATCH", itemPath(state.list, remote.id), body, remote);
          }
          if (!remote?.id) throw new Error("微软未返回待办标识。");
          const ok = verified(remote, body);
          if (!link || link.updated !== task.updatedAt || link.verified !== ok) {
            state.links[id] = { remote: remote.id, taskId: task.id, updated: task.updatedAt, verified: ok };
            this.save(state);
          }
          if (!ok) throw new Error("未能确认提前 5 分钟提醒，保留日历日程。");
          if (!link && !this.calendar.ledger[id]) {
            // The original Outlook event may have been published by a different device.
            this.calendar.ledger[id] = { taskId: task.id };
            this.calendar.write(this.calendar.ledgerKey, this.calendar.ledger);
          }
          managed.add(id);
        } catch (error) { errors.push(error.message); }
      }
      for (const [id, link] of Object.entries(state.links)) {
        if (active.has(id) || this.calendar.pending) continue;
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
    return managed;
  }
}

module.exports = { OutlookReminders };
