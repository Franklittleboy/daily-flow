const test = require("node:test");
const assert = require("node:assert/strict");
const { OutlookCalendar } = require("./google-calendar");
const { OUTLOOK } = require("./google-calendar-auth");

global.window = { require };

function fixture(request, tasks = []) {
  const local = new Map();
  const plugin = { data: { tasks, focusSessions: [] },
    app: { loadLocalStorage: k => local.get(k), saveLocalStorage: (k, v) => local.set(k, v) },
    async setDesktopTaskData(data) { this.data = data; calendar.sync(); } };
  const calendar = new OutlookCalendar(plugin, request);
  calendar.write("connected", true);
  calendar.secrets = () => ({ client: calendar.defaultClient, refresh_token: "original" });
  calendar.token = "original";
  calendar.expires = Infinity;
  return calendar;
}

test("Outlook task access is opt-in and a failed upgrade keeps the original calendar", async () => {
  for (const failure of ["denied", "offline", "wrong-account", "missing-scope"]) {
    const calendar = fixture(async ({ url, headers }) => {
      assert.equal(url, "https://graph.microsoft.com/v1.0/me/calendar?$select=id");
      if (failure === "offline") throw new Error("offline");
      const wrong = headers.Authorization === "Bearer new" && failure === "wrong-account";
      return { status: 200, json: { id: wrong ? "other" : "mine" } };
    });
    let saved;
    calendar.saveSecrets = data => { saved = data; };
    calendar.authorizeClient = async (client, provider) => {
      assert.equal(client, calendar.defaultClient);
      assert.ok(provider.scope.includes("Tasks.ReadWrite"));
      if (failure === "denied") throw new Error("denied");
      return { scope: failure === "missing-scope" ? OUTLOOK.grant : provider.scope,
        refresh_token: "new-refresh", access_token: "new", expires_in: 3600 };
    };
    await assert.rejects(calendar.testReminders(), /denied|offline|同一个账号|Tasks.ReadWrite/);
    assert.equal(saved, undefined);
    assert.equal(calendar.token, "original");
    assert.equal(calendar.read("connected"), true);
    assert.ok(!calendar.read("reminders"));
    assert.equal(calendar.login, null);
    assert.ok(!OUTLOOK.scope.includes("Tasks.ReadWrite"));
  }
});

function server() {
  const rows = new Map();
  const events = new Map();
  const calls = [];
  const task = { id: "work", title: "开会", dueDate: "2027-01-03", updatedAt: "2026-12-17T01:01:00Z",
    schedule: { start: "15:00", key: "1", zone: "Asia/Shanghai" } };
  const graph = { rows, calls, events };
  const calendar = fixture(async req => {
    const url = new URL(req.url);
    const path = decodeURIComponent(url.pathname.slice("/v1.0/me/".length));
    const body = req.body && JSON.parse(req.body);
    const ok = json => ({ status: 200, json: structuredClone(json) });
    calls.push(req.method + " " + path);
    if (path === "calendar") return ok({ id: "mine", singleValueExtendedProperties: graph.mode });
    if (path === "calendars/mine" && req.method === "PATCH") {
      graph.mode = body.singleValueExtendedProperties;
      return ok({ id: "mine" });
    }
    if (path === "calendar/events") {
      const key = url.searchParams.get("$filter").match(/value eq '([a-f0-9]+)'/)[1];
      return ok({ value: events.has(key) ? [{ id: key }] : [] });
    }
    if (path.startsWith("calendar/events/")) {
      events.delete(path.split("/").pop());
      return { status: 204 };
    }
    if (graph.offline) throw new Error("offline");
    if (path === "todo/lists") return ok({ value: [{ id: "list", displayName: "DailyFlow" }] });
    if (path === "todo/lists/list") return ok({ id: "list", isShared: !!graph.shared });
    if (path.startsWith("todo/lists/list/extensions")) {
      if (req.method === "POST") {
        if (graph.lock) return { status: 409 };
        graph.lock = { ...body, id: body.extensionName };
      }
      if (!graph.lock) return { status: 404 };
      if (req.method === "DELETE") { graph.lock = null; return { status: 204 }; }
      return ok(graph.lock);
    }
    if (path.endsWith("/linkedResources")) {
      const row = rows.get(path.split("/").at(-2));
      return ok({ value: row?.linkedResources || [] });
    }
    if (path === "todo/lists/list/tasks") {
      if (req.method === "GET") return ok({ value: [...rows.values()], "@odata.nextLink": graph.next });
      const id = "remote-" + calls.length;
      rows.set(id, { id, status: "notStarted", ...body, isReminderOn: !graph.badTime });
      if (graph.loseReply) { graph.loseReply = false; throw new Error("timeout"); }
      return ok(rows.get(id));
    }
    const id = path.split("/").pop();
    if (req.method === "PATCH") Object.assign(rows.get(id), body);
    if (req.method === "DELETE") { rows.delete(id); return { status: 204 }; }
    return ok(rows.get(id));
  }, [task, { id: "day", title: "全天", dueDate: task.dueDate }, { ...task, kind: "note", id: "note" },
    { ...task, id: "done", completed: true }]);
  calendar.authorizeClient = async (_, provider) => ({ access_token: "new", refresh_token: "new-refresh",
    expires_in: 3600, scope: provider.scope });
  calendar.saveSecrets = () => {};
  calendar.send = async (id, taskId, event) => {
    if (event) {
      calls.push("event on");
      events.set(id, event);
    } else {
      calls.push("event off");
      events.delete(id);
    }
  };
  return Object.assign(graph, { calendar, task, async start() {
    await calendar.sync();
    await calendar.testReminders();
    const state = calendar.reminders.state;
    rows.get(state.trial).status = "completed";
    calendar.reminders.save({ ...state, start: Date.now() });
    await calendar.testReminders(true);
    await calendar.reminders.activate();
  } });
}

test("the trial keeps real events until completion is returned and the user confirms the alert", async () => {
  const { calendar, events, rows, calls } = server();
  await calendar.sync();
  assert.equal(events.size, 1);
  await calendar.testReminders();
  const state = calendar.reminders.state;
  const trial = rows.get(state.trial);
  assert.match(trial.title, /提醒测试/);
  assert.equal(Date.parse(trial.reminderDateTime.dateTime + "Z"), state.start - 300000);
  await assert.rejects(calendar.reminders.activate(), /先完成/);
  await assert.rejects(calendar.testReminders(true), /还没收到/);
  trial.status = "completed";
  await assert.rejects(calendar.testReminders(true), /尚未到/);
  calendar.reminders.save({ ...state, start: Date.now() });
  await calendar.testReminders(true);
  assert.equal(rows.size, 1);
  assert.equal(events.size, 1);
  assert.equal(calendar.plugin.data.tasks[0].completed, undefined);
  await calendar.reminders.activate();
  assert.equal(events.size, 0);
  assert.equal(rows.size, 2);
  assert.ok(calls.lastIndexOf("POST todo/lists/list/tasks") < calls.indexOf("event off"));
  const real = [...rows.values()].at(-1);
  assert.equal(real.title, "开会");
  assert.equal(real.dueDateTime.dateTime, "2027-01-03T15:00:00");
  assert.deepEqual(real.reminderDateTime, { dateTime: "2027-01-03T06:55:00", timeZone: "UTC" });
  assert.ok(real.isReminderOn);
  await calendar.sync();
  assert.equal(rows.size, 2);
  assert.equal(calls.filter(call => call === "event off").length, 1);
});

test("only linked iPhone checkmarks complete tasks and reopening gets a fresh key", async () => {
  const { completeTask } = require("./core");
  const graph = server();
  await graph.start();
  const { calendar, rows } = graph;
  rows.set("unrelated", { id: "unrelated", status: "completed", title: "开会" });
  await calendar.sync();
  assert.ok(!calendar.plugin.data.tasks[0].completed);
  rows.forEach(row => { row.status = "completed"; });
  calendar.plugin.changedPaths = new Set(["sync"]);
  await calendar.sync();
  assert.ok(!calendar.plugin.data.tasks[0].completed);
  calendar.plugin.changedPaths.clear();
  await calendar.sync();
  assert.equal(calendar.plugin.data.tasks[0].completed, true);
  assert.equal(calendar.plugin.data.tasks[1].completed, false);
  calendar.plugin.data = completeTask(calendar.plugin.data, "work", false);
  await calendar.sync();
  assert.equal(rows.size, 4);
  assert.equal(calendar.plugin.data.tasks[0].completed, false);
  calendar.plugin.data = completeTask(calendar.plugin.data, "work", true);
  await calendar.sync();
  assert.equal([...rows.values()].at(-1).status, "completed");
});

test("invalid task alarms, untrusted paging, offline sync and shared lists cannot remove the existing reminder", async () => {
  const graph = server();
  const { calendar, events, rows } = graph;
  await calendar.sync();
  await calendar.testReminders();
  const state = calendar.reminders.state;
  calendar.reminders.save({ ...state, start: Date.now(), checked: true });
  graph.next = "https://example.org/?skip=2";
  await calendar.reminders.activate();
  assert.match(calendar.status, /分页/);
  assert.equal(events.size, 1);
  graph.next = undefined;
  graph.offline = true;
  await calendar.sync();
  assert.equal(events.size, 1);
  graph.offline = false;
  graph.shared = true;
  await calendar.sync();
  assert.match(calendar.status, /共享/);
  assert.equal(events.size, 1);
  graph.shared = false;
  graph.badTime = true;
  await calendar.sync();
  assert.equal(events.size, 1);
  assert.match(calendar.status, /5 分钟/);
  graph.badTime = false;
  await calendar.sync();
  assert.equal(events.size, 0);
  assert.equal(rows.size, 2);
  graph.offline = true;
  await calendar.sync();
  assert.equal(events.size, 0);
});

test("rescheduling around midnight updates a single task and clearing time retires only that link", async () => {
  const graph = server();
  await graph.start();
  const { task, calendar, rows } = graph;
  const item = [...rows.values()].at(-1);
  task.schedule.start = "00:03";
  task.title = "改期";
  await calendar.sync();
  assert.equal(item.title, "改期");
  assert.equal(item.reminderDateTime.dateTime, "2027-01-02T15:58:00");
  assert.equal(rows.size, 2);
  delete task.schedule;
  await calendar.sync();
  assert.equal(rows.size, 1);
  assert.ok(rows.has(calendar.reminders.state.trial));
});

test("a dismissed past alarm is not armed again and a failed local completion can retry", async () => {
  const graph = server();
  graph.task.dueDate = "2020-01-03";
  await graph.start();
  const { calendar, rows } = graph;
  const item = [...rows.values()].at(-1);
  item.isReminderOn = false;
  await calendar.sync();
  assert.equal(item.isReminderOn, false);
  const save = calendar.plugin.setDesktopTaskData;
  calendar.plugin.setDesktopTaskData = async () => { throw new Error("保存失败"); };
  item.status = "completed";
  await calendar.sync();
  assert.match(calendar.status, /保存失败/);
  assert.ok(!calendar.plugin.data.tasks[0].completed);
  calendar.plugin.setDesktopTaskData = save;
  await calendar.sync();
  assert.equal(calendar.plugin.data.tasks[0].completed, true);
});

test("desktop and phone settings require a separate confirmation, cancellation keeps calendar events", async () => {
  const { readFileSync } = require("node:fs");
  const { runInNewContext } = require("node:vm");
  const source = readFileSync(require.resolve("./obsidian-plugin"), "utf8");
  const buttons = new Map();
  class Setting {
    settingEl = { addClass() {} };
    setName() { return this; }
    setDesc() { return this; }
    addButton(build) { build(new Setting()); return this; }
    setButtonText(name) { this.name = name; return this; }
    setCta() { return this; }
    onClick(click) { buttons.set(this.name, click); return this; }
  }
  class Modal {
    titleEl = { setText() {} };
    contentEl = { createEl() {} };
    close() {}
    open() {}
  }
  const Platform = {};
  const pluginModule = { exports: {} };
  runInNewContext(source + "\nmodule.exports.Tab = DailyFlowSettingTab;", {
    module: pluginModule, require: name => name === "obsidian" ? {
      Platform, Modal, Setting, PluginSettingTab: class {}, ItemView: class {}, Plugin: class {}
    } : require(name)
  });
  for (const isMobile of [true, false]) {
    Platform.isMobile = isMobile;
    const { calendar, rows, events } = server();
    const tab = new pluginModule.exports.Tab();
    const render = () => {
      buttons.clear();
      tab.showOutlookReminders({}, calendar, action => action());
    };
    render();
    assert.ok(buttons.has("找回测试项"));
    await buttons.get("授权并测试")();
    calendar.reminders.save(null);
    await buttons.get("找回测试项")();
    assert.equal(rows.size, 1);
    render();
    assert.ok(!buttons.has("切换为待办…"));
    const state = calendar.reminders.state;
    rows.get(state.trial).status = "completed";
    calendar.reminders.save({ ...state, start: Date.now() });
    await buttons.get("检查回传")();
    render();
    buttons.get("切换为待办…")();
    buttons.get("保留原日程")();
    assert.equal(events.size, 1);
    assert.ok(!calendar.reminders.state.active);
    buttons.get("切换为待办…")();
    await buttons.get("已收到，确认切换")();
    assert.equal(events.size, 0);
    assert.equal(calendar.reminders.state.active, true);
  }
});

test("an accepted trial keeps its id even if the creation response omits times", async () => {
  const { calendar, rows } = server();
  const request = calendar.request;
  calendar.request = async req => {
    const result = await request(req);
    if (req.method === "POST" && req.url.endsWith("/tasks")) return { status: 201, json: { id: result.json.id } };
    return result;
  };
  await calendar.testReminders();
  const saved = calendar.reminders.state;
  assert.equal(saved.trial, [...rows.keys()][0]);
  assert.ok(!saved.checked && !saved.active);
  await assert.rejects(calendar.testReminders(true), /还没收到/);
  assert.equal(rows.size, 1);
});

test("recover the latest existing trial across midnight without another login or remote change", async () => {
  const { calendar, rows, calls } = server();
  const start = new Date(2026, 0, 4, 0, 3).getTime();
  const item = (id, when) => ({ id, title: "DailyFlow 提醒测试 · 00:03", status: "completed",
    createdDateTime: new Date(when - 610000).toISOString() });
  rows.set("latest", item("latest", start));
  rows.set("prior", item("prior", start - 86400000));
  rows.set("different", { ...item("different", start + 86400000), title: "开会 · 00:03" });
  calendar.authorizeClient = () => assert.fail("unexpected login");
  await calendar.testReminders(true);
  assert.deepEqual(calendar.reminders.state, { list: "list", trial: "latest", start });
  await assert.rejects(calendar.reminders.activate(), /先完成/);
  await calendar.testReminders(true);
  assert.equal(calendar.reminders.state.checked, true);
  assert.ok(!calendar.reminders.state.active);
  assert.ok(calls.every(call => call.startsWith("GET todo/lists")));
});

test("recovery never creates a test or a list if no matching trial exists", async () => {
  const { calendar, calls, rows } = server();
  rows.set("other", { id: "other", title: "DailyFlow 提醒测试 · 18:15 个人", createdDateTime: new Date().toISOString() });
  await assert.rejects(calendar.testReminders(true), /未找到/);
  assert.ok(!calendar.reminders.state);
  assert.ok(calls.every(call => call.startsWith("GET todo/lists")));
});

test("equivalent UTC midnight and China Standard Time alarms pass, a wrong alarm keeps the event", async () => {
  const graph = server();
  const { calendar, events, rows } = graph;
  const request = calendar.request;
  let minute = "54";
  calendar.request = async req => {
    const result = await request(req);
    if (result.json?.title === "开会") {
      const row = rows.get(result.json.id);
      row.dueDateTime = { dateTime: "2027-01-02T16:00:00.0000000", timeZone: "UTC" };
      row.reminderDateTime = { dateTime: "2027-01-03T14:" + minute + ":00.0000000", timeZone: "China Standard Time" };
      return { status: 200, json: structuredClone(row) };
    }
    return result;
  };
  await graph.start();
  assert.equal(events.size, 1);
  minute = "55";
  await calendar.sync();
  assert.equal(events.size, 0);
  assert.equal(rows.size, 2);
});

function device(graph, tasks = [structuredClone(graph.task)]) {
  const cal = fixture(graph.calendar.request, tasks);
  cal.authorizeClient = graph.calendar.authorizeClient;
  cal.saveSecrets = () => {};
  cal.send = graph.calendar.send;
  cal.reminders.save({ list: "list", active: true, multi: true, links: {} });
  return cal;
}

test("three independent clients racing to create one timed task send only one reminder", async () => {
  const graph = server();
  const clients = [device(graph), device(graph), device(graph)];
  await Promise.all(clients.map(c => c.sync()));
  await Promise.all(clients.map(c => c.sync()));
  assert.equal(graph.calls.filter(c => c === "POST todo/lists/list/tasks").length, 1);
  assert.equal(graph.rows.size, 1);
  assert.equal(graph.events.size, 0);
  const [row] = graph.rows.values();
  assert.ok(row.isReminderOn);
  assert.equal(row.reminderDateTime.dateTime, "2027-01-03T06:55:00");
  for (const c of clients) assert.equal(Object.values(c.reminders.state.links)[0].remote, row.id);
});

test("a late device recognizes an already checked item and a local completion without a link is exported", async () => {
  const graph = server();
  const mac = device(graph);
  await mac.sync();
  const [row] = graph.rows.values();
  const windows = device(graph, [{ ...graph.task, completed: true }]);
  await windows.sync();
  assert.equal(row.status, "completed");
  const phone = device(graph);
  await Promise.all([mac.sync(), phone.sync()]);
  assert.equal(phone.plugin.data.tasks[0].completed, true);
  assert.equal(mac.plugin.data.tasks[0].completed, true);
  assert.equal(graph.rows.size, 1);
  assert.equal(graph.events.size, 0);
});

test("a lost create response and offline edits never create a fallback calendar reminder", async () => {
  const graph = server();
  const mac = device(graph);
  graph.loseReply = true;
  await mac.sync();
  assert.ok(graph.lock);
  // A second device briefly sees a stale, empty list while the POST is propagating.
  const stale = device(graph);
  const request = stale.request;
  stale.request = req => req.method === "GET" && req.url.includes("/tasks?")
    ? { status: 200, json: { value: [] } } : request(req);
  await stale.sync();
  assert.equal(graph.events.size, 0);
  assert.equal(graph.rows.size, 1);
  await mac.sync();
  assert.equal(graph.rows.size, 1);
  graph.offline = true;
  mac.plugin.data.tasks[0].updatedAt = "2026-12-18T01:01:00Z";
  mac.plugin.data.tasks[0].title = "改期";
  await mac.sync();
  assert.equal(graph.events.size, 0);
  graph.offline = false;
  await mac.sync();
  assert.equal([...graph.rows.values()][0].title, "改期");
});

test("an offline stale device cannot overwrite a newer schedule or re-arm a dismissed alarm", async () => {
  const graph = server();
  const mac = device(graph);
  const phone = device(graph);
  await mac.sync();
  await phone.sync();
  const task = mac.plugin.data.tasks[0];
  task.schedule.start = "16:00";
  task.updatedAt = "2026-12-18T01:01:00Z";
  await mac.sync();
  await phone.sync();
  const [row] = graph.rows.values();
  assert.equal(row.dueDateTime.dateTime, "2027-01-03T16:00:00");
  row.isReminderOn = false;
  row.reminderDateTime = null;
  await phone.sync();
  assert.equal(row.isReminderOn, false);
  assert.equal(graph.events.size, 0);
});

test("a second device joins the verified account without sending another test, or a legacy event", async () => {
  const graph = server();
  await graph.start();
  assert.equal(graph.rows.size, 2);
  const win = fixture(graph.calendar.request, [structuredClone(graph.task)]);
  win.authorizeClient = graph.calendar.authorizeClient;
  win.saveSecrets = () => {};
  await win.sync();
  assert.match(win.status, /加入已有同步/);
  assert.ok(!graph.calls.includes("POST calendar/events"));
  await win.testReminders(false, true);
  assert.equal(win.reminders.state.active, true);
  assert.equal(win.reminders.state.list, "list");
  assert.equal(graph.rows.size, 2);
  assert.equal(Object.values(win.reminders.state.links)[0].remote, [...graph.rows.keys()].at(-1));
  assert.equal(graph.calls.filter(c => c === "POST todo/lists/list/tasks").length, 2);
  assert.equal(graph.calls.filter(c => c === "PATCH calendars/mine").length, 1);
  assert.ok(!graph.calls.includes("POST calendar/events"));
});

test("a device cannot join a different or unverified list and never sends a trial", async () => {
  const graph = server();
  const win = fixture(graph.calendar.request);
  win.authorizeClient = graph.calendar.authorizeClient;
  win.saveSecrets = () => {};
  await assert.rejects(win.testReminders(false, true), /先在已通过/);
  await graph.start();
  graph.mode[0].value = "another-list";
  await assert.rejects(win.testReminders(false, true), /核对微软账号/);
  assert.ok(!win.reminders.state);
  assert.equal(graph.rows.size, 2);
});

test("an interrupted writer expires and the next sync recovers without extra alerts", async () => {
  const graph = server();
  const win = device(graph);
  graph.lock = { owner: "another", expires: String(Date.now() + 90000) };
  await win.sync();
  assert.equal(graph.rows.size, 0);
  assert.equal(graph.events.size, 0);
  assert.equal(graph.lock.owner, "another");
  graph.lock.expires = String(Date.now() - 10000);
  await win.sync();
  assert.equal(graph.lock, null);
  await win.sync();
  assert.equal(graph.rows.size, 1);
  assert.equal(graph.lock, null);
});

test("a fresh vault with older files does not replace a newer remote edit, even after joining", async () => {
  const graph = server();
  const mac = device(graph);
  await mac.sync();
  const [row] = graph.rows.values();
  row.title = "已改期";
  row.lastModifiedDateTime = "2026-12-19T00:00:00Z";
  const mobile = device(graph);
  await mobile.sync();
  assert.equal(row.title, "已改期");
  assert.equal(graph.rows.size, 1);
  assert.equal(graph.events.size, 0);
});

test("a failed coordination check keeps calendar mode and the original event", async () => {
  const graph = server();
  const cal = graph.calendar;
  await cal.sync();
  await cal.testReminders();
  cal.reminders.save({ ...cal.reminders.state, checked: true });
  const request = cal.request;
  cal.request = req => req.url.includes("/extensions") ? { status: 403 } : request(req);
  await assert.rejects(cal.reminders.activate(), /403/);
  assert.ok(!cal.reminders.state.active);
  assert.equal(graph.events.size, 1);
  assert.equal(graph.mode, undefined);
});

test("the same completed item survives a lost local mapping and a missing linkedResources expansion", async () => {
  const graph = server();
  await graph.start();
  const row = [...graph.rows.values()].at(-1);
  row.status = "completed";
  const late = device(graph);
  const request = late.request;
  late.request = async req => {
    const res = await request(req);
    if (req.method === "GET" && req.url.includes("/tasks?")) {
      for (const item of res.json.value) delete item.linkedResources;
    }
    return res;
  };
  await late.sync();
  assert.equal(late.plugin.data.tasks[0].completed, true);
  assert.equal(graph.rows.size, 2);
  assert.equal(graph.events.size, 0);
});

test("a foreground check uses incremental reads and only a linked completion triggers reconciliation", async () => {
  const graph = server();
  await graph.start();
  const { calendar, rows, calls } = graph;
  const reminders = calendar.reminders;
  const active = [...rows.values()].at(-1);
  const path = "https://graph.microsoft.com/v1.0/me/todo/lists/list/tasks/delta";
  const next = path + "?$skiptoken=page";
  const delta = path + "?$deltatoken=state";
  const responses = [
    { value: [{ id: active.id, status: "notStarted" }], "@odata.nextLink": next },
    { value: [{ id: "unrelated", status: "completed" }], "@odata.deltaLink": delta },
    { value: [{ id: active.id, status: "completed" }], "@odata.deltaLink": delta }
  ];
  const request = calendar.request;
  const reads = [];
  calendar.request = async req => {
    if (!req.url.startsWith(path)) return request(req);
    reads.push(req);
    return { status: 200, json: responses.shift() };
  };
  calls.length = 0;
  await reminders.pollCompletions();
  assert.equal(reads.length, 2);
  assert.equal(reads[0].method, "GET");
  assert.equal(new URL(reads[0].url).searchParams.get("$select"), "id,status");
  assert.equal(reads[1].url, next);
  assert.deepEqual(calls, []);
  assert.ok(!JSON.stringify(reminders.state).includes("deltatoken"));
  active.status = "completed";
  await reminders.pollCompletions();
  assert.equal(reads[2].url, delta);
  assert.equal(calendar.plugin.data.tasks[0].completed, true);
  assert.equal(rows.size, 2);
  assert.equal(graph.events.size, 0);
  assert.ok(calls.every(call => call.startsWith("GET ")));
  await reminders.pollCompletions();
  assert.equal(reads.length, 3);
});

test("completion checks skip editing, paused or busy clients and ignore late responses", async () => {
  const graph = server();
  await graph.start();
  const { calendar, rows } = graph;
  const reminders = calendar.reminders;
  const active = [...rows.values()].at(-1);
  const requests = [];
  calendar.request = req => new Promise(resolve => requests.push({ req, resolve }));
  await calendar.setEnabled(false);
  await reminders.pollCompletions();
  calendar.write("paused", false);
  calendar.plugin.changedPaths = new Set(["incoming"]);
  await reminders.pollCompletions();
  calendar.plugin.changedPaths.clear();
  calendar.running = Promise.resolve();
  await reminders.pollCompletions();
  calendar.running = null;
  calendar.expires = 0;
  await reminders.pollCompletions();
  calendar.expires = Infinity;
  assert.equal(requests.length, 0);
  const inFlight = reminders.pollCompletions();
  await reminders.pollCompletions();
  assert.equal(requests.length, 1);
  calendar.close();
  requests[0].resolve({ status: 200, json: {
    value: [{ id: active.id, status: "completed" }],
    "@odata.deltaLink": "https://graph.microsoft.com/v1.0/me/todo/lists/list/tasks/delta?$deltatoken=late"
  } });
  await inFlight;
  assert.ok(!reminders.cursor);
  assert.ok(!calendar.plugin.data.tasks[0].completed);
});

test("invalid or throttled completion feeds back off without disabling normal sync", async () => {
  for (const response of [
    { status: 200, json: { value: [], "@odata.nextLink": "https://example.org/?page=2" } },
    { status: 200, json: { value: [] } },
    { status: 410 }, { status: 429, headers: { "Retry-After": "120" } }, null
  ]) {
    const graph = server();
    await graph.start();
    const { calendar, rows } = graph;
    const request = calendar.request;
    const reads = [];
    calendar.request = async req => {
      if (!req.url.includes("/delta") && !req.url.includes("example.org")) return request(req);
      reads.push(req.url);
      if (!response) throw new Error("offline");
      return response;
    };
    const before = Date.now();
    await calendar.reminders.pollCompletions();
    await calendar.reminders.pollCompletions();
    assert.equal(reads.length, 1);
    assert.ok(calendar.reminders.retryAfter >= before + (response?.status === 429 ? 120000 : 60000));
    assert.ok(!calendar.reminders.cursor);
    [...rows.values()].at(-1).status = "completed";
    await calendar.sync();
    assert.equal(calendar.plugin.data.tasks[0].completed, true);
    assert.equal(rows.size, 2);
  }
});

test("desktop accepts a phone completion when the view can refresh in place", async () => {
  const graph = server();
  await graph.start();
  const { calendar, rows } = graph;
  const plugin = calendar.plugin;
  const active = [...rows.values()].at(-1);
  active.status = "completed";
  const original = calendar.request;
  calendar.request = async req => {
    if (!req.url.includes("/tasks/delta?")) return original(req);
    return { status: 200, json: { value: [active], "@odata.deltaLink": req.url.split("?")[0] + "?$deltatoken=done" } };
  };
  plugin.deferTaskRefresh = true;
  await calendar.sync();
  assert.ok(!plugin.data.tasks[0].completed);
  plugin.deferTaskRefresh = false;
  await calendar.reminders.pollCompletions();
  assert.equal(plugin.data.tasks[0].completed, true);
  assert.equal(rows.size, 2);
});
