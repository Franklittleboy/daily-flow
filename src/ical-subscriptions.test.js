const test = require("node:test");
const assert = require("node:assert/strict");
const { Subscriptions, HOLIDAYS, parseCalendar, publicUrl } = require("./ical-subscriptions");
const core = require("./core");

function ics(...items) {
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:测试",
    ...items.flatMap(item => ["BEGIN:VEVENT", item, "END:VEVENT"]), "END:VCALENDAR"].join("\r\n");
}
function fixture() {
  const local = new Map();
  const app = { loadLocalStorage: key => local.get(key), saveLocalStorage: (key, value) => local.set(key, structuredClone(value)) };
  const newClient = () => new Subscriptions(app, async () => ({ status: 200, text: ics(
    "DTSTART;VALUE=DATE:20270131\nSUMMARY:春节补班",
    "DTSTART;VALUE=DATE:20270205\nSUMMARY:春节假期",
    "DTSTART;VALUE=DATE:20270206\nSUMMARY:春节假期",
    "DTSTART;VALUE=DATE:20270207\nSUMMARY:春节假期",
    "DTSTART;VALUE=DATE:20270214\nSUMMARY:春节补班") }), () => {});
  return { newClient, client: newClient() };
}

test("holiday badges are independent of festivals, lunar labels and dated events", async () => {
  const { client, newClient } = fixture();
  assert.deepEqual(client.label("2027-02-06"), {});
  await client.refresh(HOLIDAYS);
  const restored = newClient();
  assert.equal(restored.events.size, 0);
  assert.equal(restored.label("2027-01-30").festival, "北小年");
  assert.equal(restored.label("2027-01-31").mark, "班");
  assert.equal(restored.label("2027-02-04").term, "立春");
  assert.equal(restored.label("2027-02-05").mark, "休");
  assert.equal(restored.label("2027-02-05").festival, "");
  assert.equal(restored.label("2027-02-06").festival, "春节");
  assert.equal(restored.label("2027-02-07").festival, "");
  assert.equal(core.formatLunarDay("2027-02-07"), "初二");
  assert.equal(restored.label("2027-02-14").mark, "班");
  assert.equal(core.formatLunarDay("2027-02-14"), "初九");
  assert.equal(restored.label("2026-12-24").festival, "平安夜");
  assert.equal(restored.label("2026-12-25").mark, undefined);
  restored.remove(HOLIDAYS);
  assert.equal(newClient().holidays.size, 0);
});

test("ICS public URLs, folding, escaping, alarms, deduplication, cancellations and exclusive end dates", () => {
  assert.equal(publicUrl("webcal://ical.muhan.org"), HOLIDAYS);
  for (const url of ["file:///etc/example", "javascript:alert(1)", "https://name:pass@example.org", "http://example.org"]) {
    assert.throws(() => publicUrl(url));
  }
  const item = "UID:abc\r\nDTSTART;VALUE=DATE:20270204\r\nDTEND;VALUE=DATE:20270206\r\nSUMMARY:周会\\,\r\n 下午\r\nBEGIN:VALARM\r\nSUMMARY:勿显示\r\nEND:VALARM";
  const result = parseCalendar(ics(item, item, "STATUS:CANCELLED\nSUMMARY:取消\nDTSTART:20270206",
    "SUMMARY:无效日期\nDTSTART:20270230", "SUMMARY:循环\nDTSTART:20270201\nRRULE:FREQ=DAILY"));
  assert.deepEqual(result.events, ["04", "05"].map(day => ({ date: "2027-02-" + day, title: "周会,下午" })));
  assert.equal(result.skipped, 2);
  assert.throws(() => parseCalendar("<html>login</html>"));
  assert.throws(() => parseCalendar(ics(item), true));
});

test("timed subscriptions handle local midnight and IANA zones without shifting all-day holidays", () => {
  const { events } = parseCalendar(ics("DTSTART:20270131T235000\nDTEND:20270201T003000\nSUMMARY:跨月",
    "DTSTART;TZID=Asia/Shanghai:20270206T113000\nSUMMARY:会议", "DTSTART:20270206T033000Z\nSUMMARY:会议"));
  assert.deepEqual(events.slice(0, 2), [
    { title: "跨月", date: "2027-01-31", start: 1430, end: 1440 },
    { title: "跨月", date: "2027-02-01", start: 0, end: 30 }
  ]);
  assert.deepEqual(events[2], events[3]);
});

test("refresh is throttled, failures preserve the cache, unsubscribe wins over a pending download", async () => {
  const { client, newClient } = fixture();
  await client.refresh(HOLIDAYS);
  let requests = 0;
  client.request = async () => { requests++; throw Error("private data"); };
  client.updateDue();
  assert.equal(requests, 0);
  await assert.rejects(client.refresh(HOLIDAYS), /网络/);
  assert.equal(newClient().holidays.size, 5);
  client.request = async () => ({ status: 200, text: "invalid" });
  await assert.rejects(client.refresh(HOLIDAYS));
  assert.equal(client.holidays.size, 5);
  let finish;
  client.request = () => new Promise(resolve => { finish = resolve; });
  const pending = client.refresh(HOLIDAYS);
  client.remove(HOLIDAYS);
  finish({ status: 200, text: ics("DTSTART:20270131\nSUMMARY:春节补班") });
  await pending;
  assert.equal(newClient().holidays.size, 0);
});

test("refresh replaces one feed without duplicating it, and a duration can cross midnight", async () => {
  const { client } = fixture();
  client.remove(HOLIDAYS);
  const url = "https://example.org/calendar";
  let calls = 0;
  client.request = async () => {
    calls++;
    return { status: 200, text: ics("DTSTART:20270205T231500\nDURATION:PT1H\nSUMMARY:会议") };
  };
  await Promise.all([client.refresh(url), client.refresh(url)]);
  assert.equal(calls, 1);
  assert.equal(client.events.get("2027-02-06")[0].end, 15);
  await client.refresh(url);
  assert.equal(client.feeds.length, 1);
  assert.equal(client.events.get("2027-02-05").length, 1);
  client.app.saveLocalStorage = () => { throw Error(); };
  assert.throws(() => client.remove(url), /缓存/);
  assert.equal(client.events.size, 2);
});

test("independent refresh intervals for public ICS and holidays do not poll on every startup", async () => {
  const { client } = fixture();
  const other = "https://example.org/public.ics";
  await client.refresh(HOLIDAYS);
  await client.refresh(other);
  const requests = [];
  const download = client.request;
  client.request = args => { requests.push(args.url); return download(args); };
  for (const feed of client.feeds) feed.updated -= 7 * 3600000;
  client.updateDue();
  await Promise.all(client.pending.values());
  assert.deepEqual(requests, [other]);
  client.feeds[0].updated -= 7 * 86400000;
  client.updateDue();
  await Promise.all(client.pending.values());
  assert.deepEqual(requests, [other, HOLIDAYS]);
});

test("holidays start enabled only on first use and explicit removal survives restarts", async () => {
  const { client, newClient } = fixture();
  assert.deepEqual(client.feeds.map(feed => feed.url), [HOLIDAYS]);
  client.updateDue();
  client.updateDue();
  assert.equal(client.pending.size, 1);
  await Promise.all(client.pending.values());
  assert.equal(newClient().holidays.size, 5);
  client.remove(HOLIDAYS);
  const optedOut = newClient();
  optedOut.updateDue();
  assert.equal(optedOut.feeds.length, 0);
  assert.equal(optedOut.pending.size, 0);
  const url = "https://example.org/other.ics";
  await optedOut.refresh(url);
  const existing = newClient();
  existing.updateDue();
  assert.deepEqual(existing.feeds.map(feed => feed.url), [url]);
  await existing.refresh(HOLIDAYS);
  assert.equal(newClient().holidays.size, 5);
});

test("first holiday download can fail offline or be cancelled without resubscribing", async () => {
  const { client, newClient } = fixture();
  client.request = async () => { throw new Error("offline"); };
  client.updateDue();
  await Promise.allSettled(client.pending.values());
  assert.ok(client.failed.has(HOLIDAYS));
  client.updateDue();
  assert.equal(client.pending.size, 0);
  const retry = newClient();
  retry.updateDue();
  const pending = [...retry.pending.values()];
  retry.remove(HOLIDAYS);
  await Promise.all(pending);
  assert.equal(newClient().feeds.length, 0);
});
