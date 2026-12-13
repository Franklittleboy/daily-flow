const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { MobileFeishuCalendar, authorizeDevice } = require("./feishu-mobile");

function fixture(request, local = new Map()) {
  const plugin = { app: { loadLocalStorage: key => structuredClone(local.get(key)),
    saveLocalStorage: (key, value) => local.set(key, structuredClone(value)) }, data: { tasks: [] } };
  return new MobileFeishuCalendar(plugin, request, () => () => {});
}

const client = { client_id: "cli_test", client_secret: "test-secret" };
const provider = fixture().provider;
const url = "https://accounts.feishu.cn/oauth/v1/device/verify?user_code=TEST";
const device = { status: 200, json: { verification_uri_complete: url, device_code: "device", user_code: "TEST",
  expires_in: 240, interval: 2 } };
const tokens = { access_token: "test-access", expires_in: 3600, refresh_token: "test-refresh", scope: provider.scope };

test("mobile Feishu device authorization waits for consent and respects server backoff", async () => {
  const sent = [], delays = [], prompts = [];
  const replies = [device, { status: 400, json: { error: "authorization_pending" } },
    { status: 400, json: { error: "slow_down" } }, { status: 200, json: tokens }];
  const result = await authorizeDevice(async request => {
    sent.push(request);
    return replies.shift();
  }, client, provider, new AbortController().signal, (link, code) => {
    prompts.push([link, code]);
    return () => prompts.push("closed");
  }, async ms => delays.push(ms));
  assert.deepEqual(prompts, [[url, "TEST"], "closed"]);
  assert.deepEqual(delays, [2000, 2000, 7000]);
  assert.equal(sent[0].url, "https://accounts.feishu.cn/oauth/v1/device_authorization");
  assert.equal(sent[0].headers.Authorization, "Basic " + btoa("cli_test:test-secret"));
  assert.equal(new URLSearchParams(sent[0].body).get("scope"), provider.scope);
  assert.ok(!provider.scope.includes("caldav"));
  for (const req of sent.slice(1)) {
    assert.equal(req.url, provider.token);
    const form = new URLSearchParams(req.body);
    assert.equal(form.get("device_code"), "device");
    assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:device_code");
  }
  assert.equal(result.refresh_token, tokens.refresh_token);
});

test("mobile Feishu rejects unsafe links, cancellation, denied and expired requests", async () => {
  for (const error of ["access_denied", "expired_token", "cancel"]) {
    const controller = new AbortController();
    let count = 0, closed = false;
    const run = authorizeDevice(async () => ++count === 1 ? device : { status: 400, json: { error } },
      client, provider, controller.signal, () => () => { closed = true; },
      async () => { if (error === "cancel") controller.abort(); });
    await assert.rejects(run, /拒绝|取消|超时/);
    assert.equal(closed, true);
    if (error === "cancel") assert.equal(count, 1);
  }
  for (const link of ["https://accounts.feishu.cn.example.org/oauth/v1/device/verify", "javascript:alert(1)"]) {
    await assert.rejects(authorizeDevice(async () => ({ ...device, json: { ...device.json, verification_uri_complete: link } }),
      client, provider, new AbortController().signal, assert.fail), /地址无效/);
  }
});

test("mobile credentials and pending creates are encrypted, refresh rotates and desktop hashes match", async () => {
  const local = new Map();
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const task = { id: "task", title: "私人会议", dueDate: "2026-12-31",
    schedule: { key: "k", start: "10:00", end: "", zone: "Asia/Shanghai" } };
  const sent = [];
  const start = () => {
    const calendar = fixture(async req => {
      if (req.url === provider.token) return { status: 200, json: { code: 0, ...tokens, refresh_token: "rotated" } };
      if (req.url.endsWith("/primary")) return { status: 200, json: { code: 0, data: { calendars: [
        { calendar: { type: "primary", calendar_id: "main" } }] } } };
      sent.push(req);
      if (sent.length === 1) throw new Error("offline");
      return { status: 200, json: { code: 0, data: { event: { event_id: "id" } } } };
    }, local);
    calendar.localKey = key;
    calendar.plugin.data.tasks = [task];
    return calendar;
  };
  const first = start();
  await first.importClient({ appId: "cli_test", secret: "test-secret" });
  first.authorizeClient = async () => tokens;
  await first.connect();
  assert.match(first.status, /offline/);
  const calendar = start();
  await calendar.sync();
  assert.equal(calendar.status, "已同步到主日历");
  assert.equal((await calendar.secrets()).refresh_token, "rotated");
  assert.equal(sent[0].url, sent[1].url);
  assert.equal(new URL(sent[1].url).searchParams.get("idempotency_key"),
    createHash("sha256").update("task/k").digest("hex"));
  assert.deepEqual(JSON.parse(sent[1].body).reminders, [{ minutes: 5 }]);
  assert.doesNotMatch(JSON.stringify([...local]), /私人会议|test-secret|test-access|test-refresh|rotated/);
  const cipher = calendar.read("auth");
  cipher.bytes[0] ^= 1;
  await assert.rejects(calendar.decrypt(cipher), /无法解密/);
  await calendar.disconnect();
  assert.equal(calendar.read("auth"), null);
  assert.equal(calendar.read("connected"), false);
});

test("mobile setup fails closed without IndexedDB", async () => {
  const calendar = fixture();
  await assert.rejects(calendar.importClient({ appId: "cli_test", secret: "test-secret" }), /本机加密/);
  assert.equal(calendar.read("auth"), undefined);
});

function sharedFolder() {
  const files = new Map();
  const dirs = new Set();
  return { files,
    exists: async p => dirs.has(p) || files.has(p),
    list: async dir => ({ files: [...files.keys()].filter(p => p.startsWith(dir + "/")) }),
    mkdir: async p => dirs.add(p), write: async (p, v) => files.set(p, v),
    read: async p => files.get(p), remove: async p => files.delete(p) };
}

test("phone creates and desktop edits the same Feishu event after vault sync; partial sync cannot remove it", async () => {
  const { FeishuCalendar } = require("./feishu-calendar");
  const adapter = sharedFolder();
  const sent = [];
  const request = async req => {
    if (req.url.endsWith("/primary")) return { status: 200, json: { code: 0, data: { calendars: [
      { calendar: { type: "primary", calendar_id: "primary" } }] } } };
    sent.push(req);
    return { status: 200, json: { code: 0, data: { event: { event_id: "feishu-event" } } } };
  };
  const mobile = fixture(request);
  const desktop = new FeishuCalendar(fixture().plugin, request);
  const task = { id: "private-task", title: "开会", dueDate: "2026-12-31",
    schedule: { key: "k", start: "10:00", end: "", zone: "Asia/Shanghai" } };
  for (const calendar of [mobile, desktop]) {
    calendar.plugin.app.vault = { adapter };
    calendar.plugin.store = { hasTaskRecord: id => calendar.plugin.data.tasks.some(t => t.id === id) };
    calendar.secrets = () => ({ client });
    calendar.write("connected", true);
    calendar.cacheToken(tokens);
  }
  mobile.localKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  mobile.plugin.data.tasks = [task];
  await mobile.sync();
  assert.equal(mobile.status, "已同步到主日历");
  assert.equal(adapter.files.size, 1);
  const [path, contents] = [...adapter.files][0];
  assert.match(path, /^DailyFlow\/Calendar\/Feishu\/[0-9a-f-]+\.json$/);
  assert.doesNotMatch(contents, /test-secret|private-task|feishu-event|开会|test-refresh/);
  global.window = { require };
  try {
    await desktop.sync();
    assert.deepEqual(sent.map(req => req.method), ["POST"]);
    desktop.plugin.data.tasks = [{ ...task, schedule: { ...task.schedule, start: "11:00" } }];
    await desktop.sync();
    assert.equal(desktop.status, "已同步到主日历");
    assert.deepEqual(sent.map(req => req.method), ["POST", "PATCH"]);
    assert.ok(sent[1].url.endsWith("/events/feishu-event"));
    assert.deepEqual(JSON.parse(sent[1].body).reminders, [{ minutes: 5 }]);
    desktop.plugin.data.tasks[0].completed = true;
    await desktop.sync();
    assert.equal(sent[2].method, "DELETE");
    assert.equal(sent[2].url, sent[1].url);
    assert.equal(adapter.files.size, 0);
  } finally { delete global.window; }
});

test("Feishu backfills desktop links, authenticates the file and separates calendars", async () => {
  const { FeishuLinks } = require("./feishu-links");
  const adapter = sharedFolder();
  const id = "a".repeat(64);
  const links = await FeishuLinks.open(adapter, client, "one");
  const tasks = [{ id: "task", schedule: { key: "time" } }];
  const entry = { taskId: "task", eventId: "event" };
  await links.reconcile({ [id]: entry }, tasks);
  const other = await FeishuLinks.open(adapter, client, "two");
  const ledger = {};
  await other.reconcile(ledger, tasks);
  assert.deepEqual(ledger, {});
  const phone = await FeishuLinks.open(adapter, client, "one");
  await phone.reconcile(ledger, [{ id: "task" }]);
  assert.deepEqual(ledger, {});
  await phone.reconcile(ledger, tasks, () => id);
  assert.deepEqual(ledger, { [id]: entry });
  const file = links.path(id);
  const record = JSON.parse(adapter.files.get(file));
  record.bytes[0] ^= 1;
  adapter.files.set(file, JSON.stringify(record));
  await assert.rejects(links.read(id), /对应文件读取失败/);
});

test("mobile 193003 during creation recovers once and saves the new link with a five-minute reminder", async () => {
  const adapter = sharedFolder();
  const sent = [];
  const phone = fixture(async req => {
    if (req.url.endsWith("/primary")) return { status: 200, json: { code: 0, data: { calendars: [
      { calendar: { type: "primary", calendar_id: "primary" } }] } } };
    sent.push(req);
    if (sent.length === 1) return { status: 403, json: { code: 193003 } };
    return { status: 200, json: { code: 0, data: { event: { event_id: "replacement" } } } };
  });
  phone.plugin.app.vault = { adapter };
  phone.plugin.data.tasks = [{ id: "task", title: "会议", dueDate: "2026-12-31",
    schedule: { key: "k", start: "10:00", end: "10:30", zone: "Asia/Shanghai" } }];
  phone.localKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  phone.secrets = () => ({ client });
  phone.write("connected", true);
  phone.cacheToken(tokens);
  await phone.sync();
  assert.equal(phone.status, "已同步到主日历");
  await phone.sync();
  assert.equal(sent.length, 2);
  assert.notEqual(sent[0].url, sent[1].url);
  assert.equal(sent[0].body, sent[1].body);
  assert.deepEqual(JSON.parse(sent[1].body).reminders, [{ minutes: 5 }]);
  const link = await phone.links.read(await phone.hash("task/k"));
  assert.equal(link.eventId, "replacement");
  assert.equal(link.createKey, new URL(sent[1].url).searchParams.get("idempotency_key"));
});

test("mobile 193003 recovery keeps one encrypted replacement across restart and completion on another device", async () => {
  const adapter = sharedFolder();
  const task = { id: "task", title: "会议", dueDate: "2026-12-31",
    schedule: { key: "k", start: "10:00", end: "", zone: "Asia/Shanghai" } };
  const calls = [];
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  const start = (local = new Map()) => {
    const calendar = fixture(async req => {
      if (req.url.endsWith("/primary")) return { status: 200, json: { code: 0, data: { calendars: [
        { calendar: { type: "primary", calendar_id: "primary" } }] } } };
      calls.push(req);
      if (req.url.endsWith("/old") && calls.length > 2) return { status: 403, json: { code: 193003 } };
      if (calls.length === 4) throw new Error("lost");
      return { status: 200, json: { code: 0, data: { event: { event_id: calls.length === 1 ? "old" : "replacement" } } } };
    }, local);
    calendar.plugin.app.vault = { adapter };
    calendar.plugin.data.tasks = [task];
    calendar.localKey = key;
    calendar.secrets = () => ({ client });
    calendar.write("connected", true);
    calendar.cacheToken(tokens);
    return calendar;
  };
  const other = start();
  await other.sync();
  const local = new Map();
  const phone = start(local);
  await phone.sync();
  task.schedule.start = "11:00";
  await phone.sync();
  assert.match(phone.status, /会议.*lost/);
  assert.equal(calls[2].method, "PATCH");
  assert.notEqual(calls[3].url, calls[0].url);
  const restart = start(local);
  await restart.sync();
  assert.equal(restart.status, "已同步到主日历");
  assert.equal(calls[4].url, calls[3].url);
  assert.deepEqual(JSON.parse(calls[4].body).reminders, [{ minutes: 5 }]);
  assert.doesNotMatch(JSON.stringify([...adapter.files]), /会议|replacement|test-secret/);
  task.completed = true;
  await other.sync();
  assert.equal(calls[5].method, "DELETE");
  assert.ok(calls[5].url.endsWith("/events/replacement"));
  assert.equal(calls.length, 6);
  assert.equal(adapter.files.size, 0);
});
