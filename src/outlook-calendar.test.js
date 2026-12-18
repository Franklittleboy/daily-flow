const test = require("node:test");
const assert = require("node:assert/strict");
const { GoogleCalendar, OutlookCalendar } = require("./google-calendar");
const { OUTLOOK, authorize } = require("./google-calendar-auth");
global.window = { require };

test("Outlook accepts a manually entered application ID and preserves it after invalid input", () => {
  const values = new Map();
  const plugin = { app: { loadLocalStorage: key => values.get(key), saveLocalStorage: (key, value) => values.set(key, value) } };
  const calendar = new OutlookCalendar(plugin);
  assert.equal(calendar.defaultClient.client_id, "3b60e53f-f8a1-46ae-9bb2-e6eb9a10fddb");
  let saved;
  calendar.saveSecrets = value => { saved = value; };
  const id = "01234567-89ab-cdef-0123-456789abcdef";
  calendar.importClient("  " + id + "  ");
  assert.deepEqual(saved, { client: { client_id: id } });
  assert.equal(new OutlookCalendar(plugin).read("configured"), true);
  for (const input of ["", "person@outlook.com", "invalid-id"]) {
    assert.throws(() => calendar.importClient(input), /应用程序（客户端）ID/);
  }
  assert.deepEqual(saved, { client: { client_id: id } });
});

test("desktop Microsoft login requests delegated calendar permission with a localhost PKCE callback", async () => {
  const tokens = await authorize({
    provider: OUTLOOK, client: { client_id: "fixture" }, signal: new AbortController().signal,
    openBrowser: async url => {
      const auth = new URL(url);
      assert.equal(auth.origin, "https://login.microsoftonline.com");
      assert.equal(auth.searchParams.get("scope"), "https://graph.microsoft.com/Calendars.ReadWrite offline_access");
      assert.equal(auth.searchParams.get("code_challenge_method"), "S256");
      const callback = new URL(auth.searchParams.get("redirect_uri"));
      assert.equal(callback.hostname, "localhost");
      callback.hostname = "127.0.0.1";
      callback.searchParams.set("state", auth.searchParams.get("state"));
      callback.searchParams.set("code", "example");
      assert.equal((await fetch(callback)).status, 200);
    },
    request: async req => {
      assert.equal(req.url, OUTLOOK.token);
      const form = new URLSearchParams(req.body);
      assert.ok(form.get("code_verifier"));
      assert.equal(form.has("client_secret"), false);
      return { status: 200, json: { access_token: "test", refresh_token: "test", scope: "Calendars.ReadWrite" } };
    }
  });
  assert.equal(tokens.scope, "Calendars.ReadWrite");
});

test("two providers run together, pause independently and resume outstanding Outlook edits and removals", async () => {
  const local = new Map();
  const task = { id: "a", title: "会议", dueDate: "2026-12-12", schedule: { start: "10:00", end: "10:30", key: "b", zone: "Asia/Shanghai" } };
  const plugin = { data: { tasks: [task] }, app: { loadLocalStorage: key => local.get(key), saveLocalStorage: (k,v) => v ? local.set(k,v) : local.delete(k) } };
  const google = new GoogleCalendar(plugin, null);
  let googleWrites = 0;
  google.send = async () => { googleWrites++; };
  let remote;
  let creations = 0;
  const outlook = new OutlookCalendar(plugin, async ({ method, url, body }) => {
    const endpoint = new URL(url);
    assert.equal(endpoint.origin, "https://graph.microsoft.com");
    if (endpoint.pathname === "/v1.0/me/calendar") return { status: 200, json: { id: "primary" } };
    if (method === "GET") {
      assert.equal(endpoint.pathname, "/v1.0/me/calendar/events");
      assert.match(endpoint.searchParams.get("$filter"), /singleValueExtendedProperties\/any/);
      return { status: 200, json: { value: remote ? [{ id: "remote-id", "@odata.etag": '"1"' }] : [] } };
    }
    if (method === "POST") {
      creations++;
      remote = JSON.parse(body);
      assert.equal(remote.singleValueExtendedProperties[0].value, remote.transactionId);
      assert.equal(remote.reminderMinutesBeforeStart, 5);
      assert.equal(remote.isReminderOn, true);
      assert.equal(remote.start.dateTime, "2026-12-12T10:00:00");
    } else {
      assert.equal(endpoint.pathname, "/v1.0/me/calendar/events/remote-id");
      if (method === "PATCH") Object.assign(remote, JSON.parse(body));
      else { assert.equal(method, "DELETE"); remote = null; }
    }
    return { status: 200 };
  });
  for (const calendar of [google, outlook]) {
    calendar.write("connected", true); calendar.token = "demo"; calendar.expires = Infinity;
    await calendar.sync();
  }
  await outlook.setEnabled(false);
  task.title = "改期"; task.schedule.start = "10:20";
  await Promise.all([outlook.sync(), google.sync()]);
  assert.equal(googleWrites, 2);
  assert.equal(remote.subject, "会议");
  await outlook.setEnabled(true);
  assert.equal(remote.subject, "改期");
  assert.equal(creations, 1);
  await google.setEnabled(false);
  task.completed = true;
  await Promise.all([outlook.sync(), google.sync()]);
  assert.equal(remote, null);
  assert.equal(googleWrites, 2);
});
