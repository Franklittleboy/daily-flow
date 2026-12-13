const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { FeishuCalendar } = require("./feishu-calendar");

global.window = { require: name => name === "electron" ? {
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: text => Buffer.from(text),
    decryptString: buffer => buffer.toString()
  }
} : require(name) };

function fixture() {
  const local = new Map();
  const task = { id: "t", title: "会议", dueDate: "2026-12-31",
    schedule: { start: "10:00", end: "10:30", key: "when", zone: "Asia/Shanghai" } };
  const plugin = { data: { tasks: [task, { id: "untimed" }, { ...task, id: "memo", kind: "note" }] },
    app: { loadLocalStorage: key => structuredClone(local.get(key)),
      saveLocalStorage: (key, value) => local.set(key, structuredClone(value)) } };
  return { plugin, task, local };
}

const ok = data => ({ status: 200, json: { code: 0, data } });
const primary = id => ok({ calendars: [{ calendar: { type: "primary", calendar_id: id } }] });
const created = id => ok({ event: { event_id: id } });

test("Feishu login checks the callback, PKCE, offline grant, and rotates single-use refresh tokens", async () => {
  const { plugin, local } = fixture();
  plugin.data.tasks = [];
  let auth;
  const calendar = new FeishuCalendar(plugin, async req => {
    if (req.url.endsWith("/primary")) {
      assert.equal(req.method, "POST");
      return primary("mine");
    }
    assert.equal(req.method, "POST");
    const isLogin = req.url === "https://open.feishu.cn/open-apis/authen/v2/oauth/token";
    if (isLogin) {
      assert.match(req.contentType, /^application\/json/);
      const fields = JSON.parse(req.body);
      assert.equal(fields.grant_type, "authorization_code");
      assert.equal(fields.client_id, auth.get("client_id"));
      assert.equal(fields.client_secret, "test-secret");
      assert.equal(fields.code, "example");
      assert.equal(fields.redirect_uri, calendar.redirect);
      assert.equal(crypto.createHash("sha256").update(fields.code_verifier).digest("base64url"), auth.get("code_challenge"));
    } else {
      assert.equal(req.url, "https://accounts.feishu.cn/oauth/v3/token");
      const form = new URLSearchParams(req.body);
      if (form.has("code_verifier")) return { status: 400, json: { code: 20049 } };
      assert.equal(form.get("client_secret"), "test-secret");
      assert.equal(form.get("grant_type"), "refresh_token");
      assert.equal(form.get("refresh_token"), "first");
    }
    return { status: 200, json: { code: 0, access_token: "example", expires_in: 7200,
      refresh_token: isLogin ? "first" : "second", scope: auth.get("scope") } };
  });
  assert.throws(() => calendar.importClient({ appId: "invalid", secret: "" }), /App ID/);
  calendar.importClient({ appId: "cli_demo", secret: "test-secret" });
  window.electron = { shell: { openExternal: async url => {
    const login = new URL(url);
    auth = login.searchParams;
    assert.equal(login.origin, "https://accounts.feishu.cn");
    assert.equal(auth.get("client_id"), "cli_demo");
    assert.equal(auth.get("code_challenge_method"), "S256");
    assert.equal(auth.get("redirect_uri"), "http://127.0.0.1:47653/callback");
    assert.equal(auth.get("scope"), "calendar:calendar:read calendar:calendar.event:create calendar:calendar.event:update calendar:calendar.event:delete offline_access");
    assert.ok(!url.includes("test-secret"));
    const callback = new URL(calendar.redirect);
    callback.searchParams.set("code", "example");
    assert.equal((await fetch(callback)).status, 400);
    callback.searchParams.set("state", auth.get("state"));
    assert.equal((await fetch(callback)).status, 200);
  } } };
  try {
    await calendar.connect();
    assert.equal(calendar.status, "已同步到主日历");
    assert.equal(calendar.secrets().refresh_token, "first");
    calendar.expires = 0;
    await Promise.all([calendar.sync(), calendar.sync()]);
    assert.equal(calendar.secrets().refresh_token, "second");
    assert.ok(!JSON.stringify([...local]).includes("test-secret"));
    await calendar.disconnect();
    assert.equal(calendar.secrets().refresh_token, undefined);
    assert.equal(calendar.read("connected"), false);
  } finally { delete window.electron; }
});

test("Feishu identifies a PKCE rejection without exposing the response body", () => {
  const { provider } = new FeishuCalendar(fixture().plugin);
  const response = { status: 400, json: { code: 20049, error_description: "private" } };
  assert.throws(() => provider.checkTokens(response), error =>
    /PKCE.*20049/.test(error.message) && !/应用发布|private/.test(error.message));
});

test("CalDAV requests extra consent on demand, verifies the account and keeps credentials out of storage", async () => {
  const { plugin, local } = fixture();
  plugin.data.tasks = [];
  const credentials = { server_address: "caldav.feishu.cn", user_name: "fixture-user", password: "fixture-password" };
  const scope = "calendar:settings.caldav:create";
  let account = "wrong";
  let generated = 0;
  let authorizations = 0;
  const calendar = new FeishuCalendar(plugin, async req => {
    if (req.url.endsWith("/primary")) {
      return primary(req.headers.Authorization === "Bearer original" ? "mine" : account);
    }
    assert.equal(req.url, "https://open.feishu.cn/open-apis/calendar/v4/settings/generate_caldav_conf");
    assert.equal(req.method, "POST");
    assert.equal(req.headers.Authorization, "Bearer upgraded");
    assert.deepEqual(JSON.parse(req.body), { device_name: "iPhone" });
    generated++;
    return ok(credentials);
  });
  const client = { client_id: "cli_test", client_secret: "fixture" };
  calendar.saveSecrets({ client, refresh_token: "first" });
  calendar.write("connected", true);
  assert.ok(!calendar.provider.scope.includes(scope));
  calendar.cacheToken({ access_token: "original", scope: calendar.provider.scope, expires_in: 3600 });
  calendar.authorizeClient = async (saved, provider) => {
    authorizations++;
    assert.deepEqual(saved, client);
    assert.equal(provider.scope, calendar.provider.scope + " " + scope);
    return { access_token: "upgraded", refresh_token: "second", scope: provider.scope, expires_in: 3600 };
  };
  await assert.rejects(calendar.generateCalDav(), /同一团队/);
  assert.equal(calendar.secrets().refresh_token, "first");
  assert.equal(generated, 0);
  account = "mine";
  const pending = calendar.generateCalDav();
  calendar.sync();
  await assert.rejects(calendar.generateCalDav(), /等待/);
  assert.deepEqual(await pending, credentials);
  await calendar.running;
  assert.equal(calendar.status, "已同步到主日历");
  assert.equal(calendar.secrets().refresh_token, "second");
  assert.deepEqual(await calendar.generateCalDav(), credentials);
  assert.equal(authorizations, 2);
  assert.equal(generated, 2);
  assert.ok(!JSON.stringify([...local]).includes(credentials.password));
  assert.ok(!JSON.stringify(calendar.secrets()).includes(credentials.password));
});

test("CalDAV handles insufficient permission and incomplete data without leaking secrets", async () => {
  const { plugin } = fixture();
  let response = { status: 403, json: { code: 99991672, msg: "private" } };
  const calendar = new FeishuCalendar(plugin, async req => req.url.endsWith("/primary") ? primary("mine") : response);
  await assert.rejects(calendar.generateCalDav(), /连接并启用/);
  calendar.write("connected", true);
  calendar.cacheToken({ access_token: "fixture", expires_in: 3600,
    scope: calendar.provider.scope + " calendar:settings.caldav:create" });
  await assert.rejects(calendar.generateCalDav(), error =>
    error.message.includes("calendar:settings.caldav:create") && !error.message.includes("private"));
  response = ok({ password: "private" });
  await assert.rejects(calendar.generateCalDav(), /配置不完整/);
  await calendar.setEnabled(false);
  await assert.rejects(calendar.generateCalDav(), /连接并启用/);
});

test("Feishu rejects partial consent and explains missing refresh permission", () => {
  const { provider } = new FeishuCalendar(fixture().plugin);
  const json = { code: 0, access_token: "fixture", expires_in: 3600, scope: "calendar:calendar:read" };
  assert.throws(() => provider.checkTokens({ status: 200, json }), /offline_access/);
  json.refresh_token = "fixture";
  assert.throws(() => provider.checkTokens({ status: 200, json }), /calendar.event:create/);
});

test("Feishu retries a lost response after restart, updates the right event, and removes completed tasks", async () => {
  const { plugin, task } = fixture();
  const requests = [];
  const request = async req => {
    const url = new URL(req.url);
    if (url.pathname.endsWith("/primary")) return primary("me@calendar");
    requests.push({ method: req.method, url, body: req.body && JSON.parse(req.body) });
    if (requests.length === 1) throw new Error("lost reply");
    if (req.method === "POST") return created("remote/0");
    if (requests.length === 3) return { status: 200, json: { code: 99991672 } };
    return ok({});
  };
  function start() {
    const calendar = new FeishuCalendar(plugin, request);
    calendar.write("connected", true);
    calendar.token = "test";
    calendar.expires = Infinity;
    return calendar;
  }
  let calendar = start();
  await calendar.sync();
  assert.match(calendar.status, /lost reply/);
  const first = requests[0];
  assert.equal(first.url.pathname, "/open-apis/calendar/v4/calendars/me%40calendar/events");
  assert.match(first.url.searchParams.get("idempotency_key"), /^[0-9a-f]{64}$/);
  assert.equal(first.body.start_time.timestamp, String(Date.parse("2026-12-31T02:00Z") / 1000));
  assert.equal(first.body.end_time.timestamp - first.body.start_time.timestamp, 1800);
  assert.deepEqual(first.body.reminders, [{ minutes: 5 }]);
  calendar = start();
  await calendar.setEnabled(false);
  task.schedule.start = "23:59";
  task.schedule.end = "";
  await calendar.sync();
  assert.equal(requests.length, 1);
  await calendar.setEnabled(true);
  assert.match(calendar.status, /99991672/);
  assert.equal(first.url.href, requests[1].url.href);
  assert.deepEqual(first.body, requests[1].body);
  await calendar.sync();
  assert.equal(calendar.status, "已同步到主日历");
  const updated = requests[3];
  assert.equal(updated.method, "PATCH");
  assert.ok(updated.url.pathname.endsWith("/events/remote%2F0"));
  assert.equal(updated.body.end_time.timestamp, String(Date.parse("2027-01-01T00:00+08:00") / 1000));
  assert.equal(updated.body.end_time.timestamp - updated.body.start_time.timestamp, 60);
  assert.deepEqual(updated.body.reminders, [{ minutes: 5 }]);
  await calendar.sync();
  assert.equal(requests.length, 4);
  task.completed = true;
  await calendar.sync();
  assert.equal(requests[4].method, "DELETE");
  assert.equal(requests[4].url.href, updated.url.href);
  assert.deepEqual(calendar.ledger, {});
});

test("Feishu isolates event IDs by primary calendar and handles an already removed event", async () => {
  const { plugin, task } = fixture();
  const calls = [];
  async function sync(account) {
    const calendar = new FeishuCalendar(plugin, async req => {
      if (req.url.endsWith("/primary")) return primary(account);
      calls.push([req.method, new URL(req.url).pathname.split("/calendars/")[1]]);
      if (req.method === "DELETE") return { status: 403, json: { code: 193003 } };
      return created(account + "-id");
    });
    calendar.write("connected", true);
    calendar.token = "test";
    calendar.expires = Infinity;
    await calendar.sync();
    assert.equal(calendar.status, "已同步到主日历");
    await calendar.disconnect();
  }
  await sync("one");
  await sync("two");
  task.title = "改期";
  await sync("one");
  plugin.data.tasks = [];
  await sync("two");
  assert.deepEqual(calls, [["POST", "one/events"], ["POST", "two/events"],
    ["PATCH", "one/events/one-id"], ["DELETE", "two/events/two-id"]]);
});

const removed = { status: 403, json: { code: 193003, msg: "event is deleted" } };

function syncFixture(reply) {
  const { plugin, task } = fixture();
  const calls = [];
  const start = () => {
    const calendar = new FeishuCalendar(plugin, async req => {
      if (req.url.endsWith("/primary")) return primary("mine");
      calls.push({ method: req.method, url: req.url, key: new URL(req.url).searchParams.get("idempotency_key"),
        body: req.body && JSON.parse(req.body) });
      return reply(calls.length, req);
    });
    calendar.write("connected", true);
    calendar.token = "test";
    calendar.expires = Infinity;
    return calendar;
  };
  return { plugin, task, calls, start };
}

test("Feishu replaces a deleted create key once and keeps the replacement through a lost reply and restart", async () => {
  const { start, calls, task } = syncFixture(n => {
    if (n === 1) return removed;
    if (n === 2) throw new Error("offline");
    return created("replacement");
  });
  let calendar = start();
  await calendar.sync();
  assert.match(calendar.status, /会议.*offline/);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].key, calls[1].key);
  assert.deepEqual(calls[1].body.reminders, [{ minutes: 5 }]);
  task.title = "改期";
  calendar = start();
  await calendar.sync();
  assert.equal(calendar.status, "已同步到主日历");
  assert.deepEqual(calls[2], calls[1]);
  assert.equal(calls[3].method, "PATCH");
  assert.ok(calls[3].url.endsWith("/replacement"));
  assert.equal(calls[3].body.summary, "改期");
  await calendar.sync();
  assert.equal(calls.length, 4);
});

test("Feishu limits retries and distinguishes removed events from real permission errors", async () => {
  const { start, calls } = syncFixture(n => n <= 2 ? removed : { status: 403, json: { code: 99991672 } });
  const calendar = start();
  await calendar.sync();
  assert.equal(calls.length, 2);
  assert.match(calendar.status, /1 项待同步.*会议.*193003/);
  assert.doesNotMatch(calendar.status, /权限|发布/);
  await calendar.sync();
  assert.equal(calls.length, 3);
  assert.notEqual(calls[1].key, calls[2].key);
  assert.match(calendar.status, /会议.*99991672.*权限/);
  await calendar.sync();
  assert.equal(calls[3].key, calls[2].key);
});

test("Feishu skips recovery when a task is completed during the request or removed before replay", async () => {
  const a = syncFixture(() => { a.task.completed = true; return removed; });
  const calendar = a.start();
  await calendar.sync();
  assert.equal(a.calls.length, 1);
  assert.equal(calendar.status, "已同步到主日历");
  const b = syncFixture(n => {
    if (n === 1) throw new Error("lost");
    return removed;
  });
  await b.start().sync();
  b.plugin.data.tasks = [];
  const restart = b.start();
  await restart.sync();
  assert.equal(restart.status, "已同步到主日历");
  assert.deepEqual(restart.ledger, {});
  assert.deepEqual(b.calls[1], b.calls[0]);
  assert.equal(b.calls.length, 2);
});
