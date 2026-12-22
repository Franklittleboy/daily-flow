const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("mobile quick add saves today for lists, tomorrow for the calendar, or the open agenda day", async () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const pluginModule = { exports: {} };
  runInNewContext(`${source}\nmodule.exports.View = DailyFlowView;`, {
    module: pluginModule, Date,
    require: name => name === "obsidian" ? {
      Platform: { isMobile: true }, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const plugin = { data: require("./core").createEmptyData(), async setDailyData(data) { this.data = data; } };
  const view = new pluginModule.exports.View({}, plugin);
  view.render = () => {};
  const now = new Date(2026, 11, 31, 23, 59);
  const add = async expected => {
    view.openMobileQuickAdd(now);
    assert.equal(view.activeTaskComposer.dueDate, expected);
    view.activeTaskComposer.title = "新增" + plugin.data.tasks.length;
    const title = view.activeTaskComposer.title;
    await view.saveTaskComposer(true);
    assert.equal(plugin.data.tasks.find(task => task.title === title).dueDate, expected);
  };
  await add("2026-12-31");
  view.section = "calendar";
  view.anchorDate = new Date(2027, 2, 1);
  await add("2027-01-01");
  view.openMobileAgenda("2026-12-28");
  await add("2026-12-28");
  view.openMobileAgenda("2027-01-02");
  await add("2027-01-02");
  view.openMobileAgenda(null);
  await add("2027-01-01");
  view.openMobileAgenda("2027-01-05");
  view.moveCalendar(1);
  await add("2027-01-01");
});

test("mobile trend controls have touch targets and clear the floating navigation", () => {
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-trend button\s*{[^}]*min-height: 44px/);
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-trend-expanded\s*{[^}]*68px/);
  assert.match(styles, /\.is-history-open \.daily-flow-focus-overview:has\([^)]*\.daily-flow-trend\)\s*{[^}]*68px/);
});

test("mobile layout keeps responsive shell, focus, and calendar behavior", () => {
  assert.match(styles, /@media \(max-width:\s*900px\)/);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-shell\s*{/);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-focus-layout\s*{[^}]*grid-template-columns:\s*1fr/s);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-month-grid,[\s\S]*\.daily-flow-week\s*{[^}]*min-width:\s*760px/s);
});

test("mobile Feishu settings wrap controls and keep the authorization link tappable", () => {
  assert.match(styles, /\.daily-flow-mobile-feishu \.setting-item-control\s*{[^}]*flex-wrap: wrap/);
  assert.match(styles, /\.daily-flow-mobile-feishu a\.mod-cta\s*{[^}]*min-height: 44px/);
});

test("Outlook device login uses Microsoft endpoints and validates the grant, URL and cancellation", async () => {
  const { authorizeDevice } = require("./feishu-mobile");
  const { OUTLOOK } = require("./google-calendar-auth");
  const client = { client_id: "test-id" };
  const device = { device_code: "device", user_code: "public-code", expires_in: 60,
    interval: 3, verification_uri: "https://microsoft.com/devicelogin" };
  const tokens = { access_token: "access", refresh_token: "refresh", expires_in: 3600, scope: "Calendars.ReadWrite" };
  const controller = new AbortController();
  const attempts = [];
  const run = (result, start = device) => {
    const replies = [start, { error: "authorization_pending" }, result];
    return authorizeDevice(async request => {
      attempts.push(request);
      const json = replies.shift();
      return { status: json.error ? 400 : 200, json };
    }, client, OUTLOOK, controller.signal, (url, code) => {
      assert.equal(url, start.verification_uri);
      assert.equal(code, device.user_code);
      return () => {};
    }, async ms => assert.equal(ms, 3000));
  };
  assert.deepEqual(await run(tokens), tokens);
  assert.equal(attempts[0].url, "https://login.microsoftonline.com/common/oauth2/v2.0/devicecode");
  assert.equal(new URLSearchParams(attempts[0].body).get("scope"), OUTLOOK.scope);
  assert.equal(attempts[1].url, OUTLOOK.token);
  assert.equal(new URLSearchParams(attempts[1].body).get("device_code"), "device");
  for (const req of attempts) assert.ok(!req.body.includes("client_secret") && !req.headers.Authorization);
  await assert.rejects(run({ ...tokens, scope: "User.Read" }), /读写/);
  await assert.rejects(run({ error: "authorization_declined" }), /拒绝/);
  await assert.rejects(run({ error: "invalid_client" }), /公共客户端流/);
  const current = "https://login.microsoft.com/device";
  assert.deepEqual(await run(tokens, { ...device, verification_uri: current }), tokens);
  for (const verification_uri of ["https://microsoft.com.fake.test/devicelogin",
    "https://login.microsoft.com.fake.test/device", "http://login.microsoft.com/device",
    current + "?redirect_uri=https://example.org", "https://login.microsoft.com/other"]) {
    await assert.rejects(run(tokens, { ...device, verification_uri }), /地址无效/);
  }
  await assert.rejects(run(tokens, { ...device, verification_uri: current, user_code: "" }), /地址无效/);
  controller.abort();
  await assert.rejects(run(tokens), /取消/);
});

test("mobile Outlook encrypts and rotates its refresh token, reuses the desktop event and removes reminders for all-day tasks", async () => {
  const { MobileOutlookCalendar } = require("./feishu-mobile");
  const { OUTLOOK } = require("./google-calendar-auth");
  const { createHash } = require("node:crypto");
  const local = new Map();
  const task = { id: "task", dueDate: "2027-01-03", title: "同步", schedule: { key: "event", start: "10:00", zone: "Asia/Shanghai" } };
  const plugin = { app: { loadLocalStorage: k => local.get(k), saveLocalStorage: (k,v) => local.set(k,v) }, data: { tasks: [task] } };
  const actions = [];
  const calendar = new MobileOutlookCalendar(plugin, async request => {
    if (request.url === OUTLOOK.token) {
      assert.equal(new URLSearchParams(request.body).get("refresh_token"), "old");
      return { status: 200, json: { refresh_token: "new-refresh", access_token: "access", expires_in: 3600 } };
    }
    const url = new URL(request.url);
    if (request.method === "GET") {
      assert.ok(url.searchParams.get("$filter").includes(createHash("sha256").update("task/event").digest("hex")));
      return { status: 200, json: { value: [{ id: "desktop" }] } };
    }
    assert.ok(url.pathname.endsWith("/desktop"));
    actions.push(request.method);
    if (request.method === "PATCH") assert.equal(JSON.parse(request.body).reminderMinutesBeforeStart, 5);
    return { status: 200 };
  });
  calendar.localKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  await calendar.saveSecrets({ client: { client_id: "test-id" }, refresh_token: "old" });
  calendar.write("connected", true);
  await calendar.sync();
  assert.equal((await calendar.secrets()).refresh_token, "new-refresh");
  assert.doesNotMatch(JSON.stringify([...local]), /new-refresh/);
  delete task.schedule;
  await calendar.sync();
  assert.deepEqual(actions, ["PATCH", "DELETE"]);
  await calendar.disconnect();
  assert.equal(calendar.read("auth"), null);
});

test("mobile lift keeps the card gutter and expanded statistics clear the floating navigation", () => {
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-touch-lift:has\(> \.daily-flow-task-row\)[^{]*\{[^}]*border-radius: 14px/);
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-pomodoro-expanded \.daily-flow-pomodoro-grid \{ padding-bottom: 76px/);
});

test("desktop and mobile Outlook offer only direct connection", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const pluginModule = { exports: {} };
  const Platform = { isMobile: true };
  const buttons = [];
  class Setting {
    settingEl = { addClass() {} };
    setName() { return this; }
    setDesc(text) { this.description = text; return this; }
    addButton(create) { create(this); return this; }
    setButtonText(label) { buttons.push(label); return this; }
    setCta() { return this; }
    onClick() { return this; }
  }
  runInNewContext(source + "\nmodule.exports.Tab = DailyFlowSettingTab;", {
    module: pluginModule,
    require: name => name === "obsidian" ? {
      Platform, Setting, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const tab = new pluginModule.exports.Tab();
  for (const isMobile of [true, false]) {
    Platform.isMobile = isMobile;
    for (const configured of [false, true]) {
      buttons.length = 0;
      tab.showCalendar({}, { provider: { name: "Outlook" }, read: key => key === "configured" && configured });
      assert.deepEqual(buttons, ["登录微软账号"]);
    }
  }
});

test("mobile task and agenda titles stay flat", () => {
  assert.match(styles, /button\.daily-flow-task-body, button\.daily-flow-agenda-title\)\s*{[^}]*background: transparent !important;[^}]*box-shadow: none !important;/);
});

test("phone task rows omit the repeated inbox label and narrow calendar cells fit the count", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  assert.doesNotMatch(source, /daily-flow-mobile-list-name/);
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-calendar-task:has\(\.daily-flow-pomodoro-count\)\s*{[^}]*display: flex/);
  assert.match(styles, /\.daily-flow-week-lane \[data-pomodoro-task\] \.daily-flow-pomodoro-count { grid-area: 1 \/ 2/);
});

test("mobile Outlook requests tasks only on opt-in and requires both grants", async () => {
  const { authorizeDevice } = require("./feishu-mobile");
  const { OUTLOOK } = require("./google-calendar-auth");
  const provider = { ...OUTLOOK, scope: OUTLOOK.scope + " https://graph.microsoft.com/Tasks.ReadWrite" };
  const run = scope => authorizeDevice(async req => {
    if (req.url === OUTLOOK.token) return { status: 200, json: {
      access_token: "test", refresh_token: "test", expires_in: 3600, scope
    } };
    assert.equal(new URLSearchParams(req.body).get("scope"), provider.scope);
    return { status: 200, json: { user_code: "code", device_code: "device", expires_in: 60,
      verification_uri: "https://microsoft.com/devicelogin" } };
  }, { client_id: "fixture" }, provider, new AbortController().signal, () => () => {}, async () => {});
  await assert.rejects(run("Calendars.ReadWrite"), /Tasks.ReadWrite/);
  await assert.rejects(run("Tasks.ReadWrite"), /日历读写/);
  assert.ok((await run("Calendars.ReadWrite https://graph.microsoft.com/Tasks.ReadWrite")).access_token);
});

test("mobile habit year grid separates years, includes leap day and counts only completed days", () => {
  const { annualData } = require("./habit-mobile");
  const { newHabit } = require("./habits");
  const habit = { ...newHabit("2024-02-01"), name: "读书", mode: "auto", goal: 2 };
  const done = { status: "done", amount: 2 };
  const records = {
    "2024-02-29": done, "2026-12-15": done, "2026-12-19": done, "2026-12-20": done,
    "2026-12-21": done, "2026-12-22": { status: "partial", amount: 1 }, "2026-12-23": done
  };
  const annual = year => annualData({ habit, records }, year, "2026-12-22", "monday");
  const result = annual(2026);
  assert.equal(result.days.length, 365);
  assert.deepEqual(result.days.flatMap((d, i) => d.done ? [i] : []), [348, 352, 353, 354]);
  assert.deepEqual([result.count, result.longest, result.amount], [4, 3, 9]);
  assert.equal(result.days[356].available, false);
  const leap = annual(2024);
  assert.equal(leap.days.length, 366);
  assert.deepEqual(leap.days[59], { day: "2024-02-29", done: true, available: true });
});
