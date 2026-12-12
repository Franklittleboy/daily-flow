const test = require("node:test");
const assert = require("node:assert/strict");
const { GoogleCalendar, eventFor } = require("./google-calendar");
const { parseClient } = require("./google-calendar-auth");
global.window = { require };

const task = { id: "t", title: "开会", dueDate: "2026-12-31", schedule: {
  key: "k", start: "10:00", end: "10:30", zone: "Asia/Shanghai" } };
const scope = "https://www.googleapis.com/auth/calendar.events.owned";

test("primary calendar has a single five minute popup for a range and for a clock time", () => {
  const range = eventFor(task);
  assert.deepEqual(range.reminders, { useDefault: false, overrides: [{ method: "popup", minutes: 5 }] });
  assert.deepEqual(range.start, { dateTime: "2026-12-31T10:00:00", timeZone: "Asia/Shanghai" });
  assert.equal(range.end.dateTime, "2026-12-31T10:30:00");
  const point = eventFor({ ...task, schedule: { ...task.schedule, start: "23:59", end: "" } });
  assert.equal(Object.hasOwn(point, "endTimeUnspecified"), false);
  assert.deepEqual(point.end, { dateTime: "2027-01-01T00:00:00", timeZone: "Asia/Shanghai" });
  assert.deepEqual(point.reminders, range.reminders);
});

test("calendar cleanup waits for a synced task file or an explicit deletion", async () => {
  const plugin = {
    data: { tasks: [] },
    app: { loadLocalStorage: key => key.endsWith("-connected"), saveLocalStorage() {} },
    store: { hasTaskRecord: id => id === "deleted" }
  };
  const calendar = new GoogleCalendar(plugin, () => {});
  calendar.ledger = { a: { taskId: "pending" }, b: { taskId: "deleted" } };
  const sent = [];
  calendar.send = async (...args) => sent.push(args);
  await calendar.sync();
  assert.deepEqual(sent, [["b", "deleted", null]]);
  assert.deepEqual(Object.keys(calendar.ledger), ["a"]);
});

test("only a Google desktop client is accepted", () => {
  const client = { client_id: "test.apps.googleusercontent.com", client_secret: "fixture" };
  assert.deepEqual(parseClient({ installed: client }), client);
  assert.throws(() => parseClient({ web: client }));
});

test("Google rejects a sync with the API reason and retries the same timed task", async () => {
  const storage = new Map([["daily-flow-google-connected", true]]);
  const timed = { ...task, schedule: { ...task.schedule, end: "" } };
  const plugin = { data: { tasks: [timed] }, app: {
    loadLocalStorage: key => storage.get(key), saveLocalStorage: (key, value) => storage.set(key, value)
  } };
  const inserts = [];
  const calendar = new GoogleCalendar(plugin, async ({ method, body }) => {
    if (method === "GET") return { status: 404 };
    assert.equal(method, "POST");
    const event = JSON.parse(body);
    assert.deepEqual(event.end, { dateTime: "2026-12-31T10:01:00", timeZone: "Asia/Shanghai" });
    assert.equal(Object.hasOwn(event, "endTimeUnspecified"), false);
    inserts.push(event.id);
    return inserts.length === 1
      ? { status: 400, json: { error: { errors: [{ reason: "invalid", message: "Invalid start time." }] } } }
      : { status: 200 };
  });
  calendar.token = "test";
  calendar.expires = Infinity;
  await calendar.sync();
  assert.match(calendar.status, /400.*invalid.*Invalid start time/);
  await calendar.sync();
  assert.equal(calendar.status, "已同步到主日历");
  assert.equal(inserts.length, 2);
  assert.equal(inserts[0], inserts[1]);
});

test("calendar reconciliation retries an ambiguous insert after restart and keeps unrelated events", async () => {
  const storage = new Map([["daily-flow-google-connected", true]]);
  const app = { loadLocalStorage: k => structuredClone(storage.get(k)), saveLocalStorage: (k,v) => storage.set(k, structuredClone(v)) };
  const plugin = { app, data: { tasks: [structuredClone(task), { id: "old", dueDate: task.dueDate }] } };
  const events = new Map([["unrelated", { summary: "其他日程" }]]);
  let loseReply = true;
  const request = async ({ method, url, body, headers }) => {
    const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
    assert.ok(url === base || url.startsWith(base + "/"));
    const id = url.slice(base.length + 1);
    const event = events.get(id);
    if (method === "GET") return { status: event ? 200 : 404, json: event };
    if (method === "POST") {
      const data = JSON.parse(body);
      assert.equal(events.has(data.id), false);
      events.set(data.id, { ...data, etag: '"1"' });
      if (loseReply) { loseReply = false; throw Error("offline"); }
    } else {
      assert.equal(headers["If-Match"], event.etag);
      if (method === "PATCH") Object.assign(event, JSON.parse(body));
      else if (method === "DELETE") events.delete(id);
      else assert.fail(method);
    }
    return { status: 200 };
  };
  function start() {
    const client = new GoogleCalendar(plugin, request);
    client.token = "test"; client.expires = Infinity;
    return client;
  }
  let client = start();
  await client.sync();
  assert.match(client.status, /待同步/);
  client = start();
  await client.sync();
  assert.equal(events.size, 2);
  const timed = plugin.data.tasks[0];
  timed.schedule.start = "10:20"; timed.schedule.end = ""; timed.title = "改期";
  await client.sync();
  assert.equal([...events.values()][1].start.dateTime, "2026-12-31T10:20:00");
  timed.completed = true;
  await client.sync();
  assert.deepEqual([...events.keys()], ["unrelated"]);
  timed.completed = false; timed.schedule.key = "restored";
  await client.sync();
  assert.equal(events.size, 2);
  plugin.data.tasks = [];
  await client.sync();
  assert.deepEqual([...events.keys()], ["unrelated"]);
});

test("desktop web login uses the bundled client without an import and exchanges a state-checked PKCE code", async () => {
  const crypto = require("node:crypto");
  const storage = new Map();
  const plugin = { data: { tasks: [] }, app: {
    loadLocalStorage: key => storage.get(key), saveLocalStorage: (key, value) => storage.set(key, value)
  } };
  const bundledClient = { client_id: "demo.apps.googleusercontent.com", client_secret: "fixture" };
  let auth;
  const request = async ({ url, body }) => {
    assert.equal(url, "https://oauth2.googleapis.com/token");
    const fields = new URLSearchParams(body);
    assert.equal(fields.get("client_id"), bundledClient.client_id);
    assert.equal(fields.get("client_secret"), bundledClient.client_secret);
    assert.equal(fields.get("code"), "test-code");
    assert.equal(fields.get("redirect_uri"), auth.get("redirect_uri"));
    assert.equal(crypto.createHash("sha256").update(fields.get("code_verifier")).digest("base64url"), auth.get("code_challenge"));
    return { status: 200, json: { scope, access_token: "example", refresh_token: "example" } };
  };
  const calendar = new GoogleCalendar(plugin, request, bundledClient);
  let saved;
  calendar.saveSecrets = value => { saved = value; };
  window.electron = { shell: { openExternal: async url => {
      const consent = new URL(url);
      assert.equal(consent.origin, "https://accounts.google.com");
      auth = consent.searchParams;
      assert.equal(auth.get("client_id"), bundledClient.client_id);
      assert.equal(auth.has("client_secret"), false);
      assert.equal(auth.get("scope"), scope);
      const cb = new URL(auth.get("redirect_uri"));
      assert.equal(cb.hostname, "127.0.0.1");
      cb.searchParams.set("code", "test-code");
      assert.equal((await fetch(cb)).status, 400);
      cb.searchParams.set("state", auth.get("state"));
      assert.equal((await fetch(cb)).status, 200);
    } } };
  try {
    assert.equal(calendar.read("configured"), undefined);
    await calendar.connect();
    assert.equal(calendar.read("connected"), true);
    assert.deepEqual(saved, { client: bundledClient, refresh_token: "example" });
  } finally {
    delete window.electron;
  }
});
