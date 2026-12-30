const assert = require("node:assert/strict");
const test = require("node:test");
const { newHabit, validate, summary, progress, reminders } = require("./habits");
const { HabitStore } = require("./habit-store");

const habit = changes => ({ ...newHabit("2024-12-15"), name: "阅读", ...changes });
const done = { status: "done", amount: 2 };

test("habit overview matches the December example and preserves all-time figures across months", () => {
  const h = habit({ start: "2026-12-15", mode: "auto", goal: 2 });
  const stats = summary(h, { "2026-12-15": done, "2026-12-20": done, "2026-12-21": done }, "2026-12-21");
  assert.deepEqual(stats.monthStats("2026-12"), {
    count: 3, total: 3, rate: 18, streak: 2, longest: 2, amount: 6, all: 6
  });
  assert.equal(stats.monthStats("2027-01").count, 0);
  assert.equal(stats.monthStats("2027-01").all, 6);
  assert.equal(stats.due("2026-12-14"), false);
});

test("habit automatic and manual quantities preserve partial totals, mood and journal when resetting", () => {
  const h = habit({ mode: "auto", goal: 0.3, step: 0.1 });
  const first = progress(h, { note: "记录", mood: "laugh" }, "add");
  assert.equal(first.status, "partial");
  const second = progress(h, first, "add");
  assert.equal(summary(h, { "2024-12-15": second }, "2024-12-15").monthStats("2024-12").amount, 0.2);
  const third = progress(h, second, "add");
  assert.equal(third.status, "done");
  assert.equal(third.amount, 0.3);
  assert.deepEqual(progress(h, third, "reset"), { note: "记录", mood: "laugh" });
  const manual = { ...h, mode: "manual" };
  assert.equal(progress(manual, first, "add", 0.25).amount, 0.35);
  assert.equal(progress(manual, third, "set", 0.2).status, "partial");
  assert.throws(() => progress(manual, null, "set", 0), /大于零/);
  assert.equal(progress({ ...h, mode: "all" }, null, "add").amount, h.goal);
  assert.equal(progress(habit(), null, "add").status, "done");
});

test("habit weekly quotas reset on the configured week boundary and intervals cross leap day", () => {
  const h = habit({ frequency: "weekly", weekly: 2 });
  const records = { "2024-12-16": done, "2024-12-18": done };
  assert.equal(summary(h, records, "2024-12-22").due("2024-12-22"), false);
  assert.equal(summary(h, records, "2024-12-22", "sunday").due("2024-12-22"), true);
  assert.equal(summary(h, records, "2024-12-23").due("2024-12-23"), true);
  const everyOther = summary(habit({ start: "2024-02-27", frequency: "interval" }), {}, "2024-03-10");
  assert.ok(everyOther.due("2024-02-29"));
  assert.ok(!everyOther.due("2024-03-01"));
  assert.ok(everyOther.due("2024-03-02"));
});

test("habit scheduled streaks ignore rest days and skips but break on misses, and finite goals stop", () => {
  const h = habit({ days: [1, 3, 5] });
  const records = { "2024-12-16": done, "2024-12-18": { status: "skip" }, "2024-12-20": done };
  assert.equal(summary(h, records, "2024-12-23").streak, 2);
  assert.equal(summary(h, records, "2024-12-24").streak, 0);
  assert.equal(summary(h, records, "2024-12-24").longest, 2);
  assert.equal(summary(h, { ...records, "2024-12-18": { status: "miss" } }, "2024-12-23").streak, 1);
  const finished = summary({ ...h, duration: 2 }, records, "2024-12-24");
  assert.equal(finished.end, "2024-12-20");
  assert.equal(finished.due("2024-12-23"), false);
  assert.equal(finished.monthStats("2024-12").rate, 100);
});

test("habit reminders fire once per time and suppress completed, skipped, archived and off days", () => {
  const instant = new Date(2024, 11, 16, 9, 30);
  const h = habit({ reminders: ["09:30", "15:30"] });
  const seen = new Map();
  const items = [{ habit: h, records: {} }];
  assert.deepEqual(reminders(items, instant, seen), ["阅读"]);
  assert.deepEqual(reminders(items, instant, seen), []);
  instant.setHours(15);
  assert.deepEqual(reminders(items, instant, seen), ["阅读"]);
  for (const status of ["done", "skip", "miss"]) {
    assert.deepEqual(reminders([{ habit: h, records: { "2024-12-16": { status } } }], instant, new Map()), []);
  }
  for (const change of [{ archived: "2024-12-16" }, { days: [2] }, { start: "2024-12-17" }]) {
    assert.deepEqual(reminders([{ habit: { ...h, ...change }, records: {} }], instant, new Map()), []);
  }
});

test("habit settings reject incomplete input, invalid dates, reminders and schedules", () => {
  for (const change of [{ name: " " }, { days: [] }, { goal: 0 }, { start: "2025-02-29" },
    { weekly: 8 }, { interval: 0 }, { reminders: ["24:30"] }, { step: Infinity }]) {
    assert.throws(() => validate(habit(change)));
  }
});

function vaultFixture() {
  const files = new Map([["DailyFlow/Tasks/unchanged.md", "原始待办"], ["DailyFlow/storage.json", "{}"]]);
  const writes = [];
  const errors = [];
  const dirs = new Set();
  const write = (path, text) => { files.set(path, text); writes.push(path); };
  const vault = {
    getAbstractFileByPath(path) {
      if (path === "DailyFlow/Habits/Monthly" && dirs.has(path)) return { children: [...files.keys()].filter(k => k.startsWith(path + "/")).map(path => ({ path })) };
      if (path === "DailyFlow/Habits") return { children: [...files.keys()].map(path => ({ path })) };
      return files.has(path) ? { path } : null;
    },
    read: async file => files.get(file.path),
    createFolder: async path => { assert.match(path, /^DailyFlow\/Habits/); dirs.add(path); },
    create: async (path, text) => { assert.ok(!files.has(path)); write(path, text); },
    process: async (file, fn) => write(file.path, fn(files.get(file.path)))
  };
  return { files, writes, errors, store: device => new HabitStore(vault, () => {}, e => errors.push(e), () => device) };
}

test("habit vault stores one definition and one file per day, reloads without writes and leaves tasks alone", async () => {
  const { files, writes, store } = vaultFixture();
  const a = store();
  await a.open();
  assert.deepEqual(writes, []);
  const h = habit();
  await a.save(h);
  await a.record(h, "2024-12-15", undefined, done);
  await a.record(h, "2024-12-16", undefined, { ...done, note: "完成" });
  assert.deepEqual(writes, ["DailyFlow/Habits/" + h.id + ".json", "DailyFlow/Habits/" + h.id + "/2024-12-15.json",
    "DailyFlow/Habits/" + h.id + "/2024-12-16.json"]);
  const b = store();
  await b.open();
  assert.equal(b.items[0].records["2024-12-16"].note, "完成");
  await b.save(h, h);
  await b.record(h, "2024-12-15", done, done);
  assert.equal(writes.length, 3);
  await b.save({ ...h, archived: "2024-12-16" }, h);
  assert.equal(b.items[0].records["2024-12-16"].status, "done");
  await b.save({ ...h, deleted: true }, b.items[0].habit);
  assert.equal(b.items.length, 0);
  assert.equal(files.get("DailyFlow/Tasks/unchanged.md"), "原始待办");
  assert.equal(files.get("DailyFlow/storage.json"), "{}");
  await assert.rejects(a.record(h, "2999-01-01", undefined, done), /无法打卡/);
});

test("habit concurrent day edits reject stale writes, preserve other days and recover after reload", async () => {
  const { store, writes, files } = vaultFixture();
  const h = habit();
  const a = store(), b = store();
  await a.save(h);
  await a.record(h, "2024-12-15", undefined, done);
  await b.open();
  await a.record(h, "2024-12-15", done, { ...done, note: "电脑" });
  await b.record(h, "2024-12-16", undefined, done);
  await assert.rejects(b.record(h, "2024-12-15", done, { ...done, note: "手机" }), /未覆盖/);
  clearTimeout(b.timer);
  assert.equal(JSON.parse(files.get(writes[1])).note, "电脑");
  await b.load([writes[1]]);
  assert.equal(b.items[0].records["2024-12-15"].note, "电脑");
  assert.equal(b.items[0].records["2024-12-16"].status, "done");
});

test("habit sync ignores malformed foreign records without replacing a known good day", async () => {
  const { store, writes, files, errors } = vaultFixture();
  const h = habit();
  const a = store();
  await a.save(h);
  await a.record(h, "2024-12-15", undefined, done);
  files.set(writes[1], "{");
  await a.load([writes[1]]);
  assert.equal(errors.length, 1);
  assert.equal(a.items[0].records["2024-12-15"].status, "done");
  await assert.rejects(a.record(h, "2024-12-15", done, { ...done, note: "新数据" }));
  assert.equal(files.get(writes[1]), "{");
});

test("opening a habit from Today or Next 7 Days selects the active list and current detail", () => {
  const { initialState } = require("./habit-page");
  const ui = { app: { loadLocalStorage: () => true } };
  const state = initialState(ui, "habit-1");
  assert.equal(state.archive, false);
  assert.equal(state.selected, "habit-1");
  assert.equal(state.detail, true);
  assert.equal(state.grid, true);
  assert.equal(state.center, state.day);
  assert.equal(state.month, state.day.slice(0, 7));
  assert.equal(initialState(ui).detail, false);
});

test("habit journals show mood or text in reverse order without fabricating logs for ordinary check-ins", () => {
  const { journalDays } = require("./habit-page");
  assert.deepEqual(journalDays({
    "2026-12-15": { ...done, mood: "laugh" }, "2026-12-19": { note: "坚持" },
    "2026-12-20": done, "2026-12-21": { ...done, note: "" }
  }), ["2026-12-19", "2026-12-15"]);
  assert.deepEqual(journalDays({}), []);
});

test("habit calendar shows today's outstanding goals and completed history, independently of task visibility", () => {
  const { calendarHabits } = require("./habit-page");
  const day = "2026-12-21", before = "2026-12-20";
  const item = (name, records, changes) => {
    const h = habit({ name, ...changes });
    return { habit: h, records, stats: summary(h, records, day) };
  };
  const items = [
    item("待打卡", {}), item("部分", { [day]: { status: "partial", amount: 1 } }),
    item("已打卡", { [day]: done, [before]: done }), item("已跳过", { [day]: { status: "skip" } }),
    item("未完成", { [day]: { status: "miss" } }), item("休息日", {}, { days: [2] }),
    item("已归档", { [before]: done }, { archived: before })
  ];
  const settings = { "daily-flow-habit-tasks": false };
  const ui = { app: { loadLocalStorage: key => settings[key] }, store: { overview: () => items } };
  const entries = calendarHabits({}, ui, day);
  assert.deepEqual(entries(before).map(e => e.habit.name), ["已打卡", "已归档"]);
  assert.deepEqual(entries(day).map(e => [e.habit.name, e.completed]), [["待打卡", false], ["部分", false], ["已打卡", true]]);
  assert.deepEqual(entries("2026-12-22"), []);
  settings["daily-flow-habit-calendar"] = false;
  assert.equal(calendarHabits({}, ui, day), null);
});

test("habit calendar manual entries add the entered amount instead of the automatic step or whole goal", () => {
  for (const mode of ["auto", "manual", "all"]) {
    const h = habit({ mode, goal: 2, step: 1 });
    const partial = progress(h, { note: "晨跑" }, "manual", 0.7);
    assert.equal(partial.amount, 0.7);
    const completed = progress(h, partial, "manual", 1.3);
    assert.deepEqual(completed, { ...done, note: "晨跑" });
    assert.deepEqual(progress(h, completed, "reset"), { note: "晨跑" });
  }
});

test("selecting the same habit day twice restores seven check-ins and keeps them aligned when paging", () => {
  const source = require("node:fs").readFileSync(require.resolve("./habit-page"), "utf8");
  const element = () => ({
    children: [], dataset: {}, classList: { toggle() {}, add() {} }, setAttribute() {}, addEventListener() {},
    append(...children) { this.children.push(...children); }
  });
  const m = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports = { dateStrip, habitRow };", {
    module: m,
    require: name => name === "./habit-icons" ? { statIcon: element } : name === "./habit-dialogs" ? {
      element, badge: element, button: (label, click) => ({ ...element(), label, click }),
      iconButton: (_, icon, label, click) => ({ ...element(), click })
    } : require(name)
  });
  const settings = new Map();
  const app = { loadLocalStorage: key => settings.get(key), saveLocalStorage: (key, value) => settings.set(key, value) };
  const ui = { now: "2026-01-03", getIcon: element, app };
  const reopen = selected => require("./habit-page").initialState({ app }, selected);
  assert.equal(reopen().day, reopen().last);
  const state = { day: null, last: ui.now };
  const h = habit({ start: "2026-01-01" });
  const item = { habit: h, records: {}, stats: summary(h, {}, ui.now) };
  const strip = () => m.exports.dateStrip(ui, state, [item], () => {}).children;
  const checks = () => m.exports.habitRow(ui, item, state.day, () => {}, state.last).children[1];
  strip().at(-1).click();
  assert.equal(state.day, ui.now);
  assert.equal(checks().label, "2026-01-03 打卡");
  strip().at(-1).click();
  assert.equal(state.day, null);
  assert.equal(checks().children.length, 7);
  assert.equal(checks().children[0].label, "2025-12-28 打卡");
  assert.equal(checks().children.filter(b => b.disabled).length, 4);
  assert.equal(reopen().day, null);
  assert.equal(reopen(h.id).day, reopen().last);
  strip()[0].click();
  assert.equal(state.day, null);
  assert.equal(checks().children.at(-1).label, "2025-12-27 打卡");
  assert.equal(reopen().day, null);
  strip()[2].click();
  assert.equal(state.day, "2025-12-21");
  const restored = reopen();
  assert.equal(restored.day, require("./habits").today());
  assert.equal(restored.last, restored.day);
  assert.equal(settings.size, 1);
});

test("a custom completion message belongs to one habit and does not rewrite other definitions or logs", async () => {
  const { store, writes } = vaultFixture();
  const first = habit(), other = habit({ name: "散步" });
  const a = store();
  await a.open();
  await a.save(first);
  await a.save(other);
  await a.record(first, first.start, undefined, done);
  writes.length = 0;
  await a.save({ ...first, motto: "坚持每一天" }, first);
  const b = store();
  await b.open();
  assert.equal(b.items.find(i => i.habit.id === first.id).habit.motto, "坚持每一天");
  assert.equal(b.items.find(i => i.habit.id === other.id).habit.motto, undefined);
  assert.deepEqual(writes, ["DailyFlow/Habits/" + first.id + ".json"]);
  assert.throws(() => validate({ ...first, motto: {} }), /完成寄语/);
});

test("habit details, list and day menus offer focus once and start either mode without checking in", () => {
  const source = require("node:fs").readFileSync(require.resolve("./habit-page"), "utf8");
  const module = { exports: {} };
  let options;
  require("node:vm").runInNewContext(source + "\nmenu = capture; module.exports = {habitMenu, dayMenu};", {
    module, require, capture: (ui, event, actions) => { options = actions; }
  });
  const { habitMenu, dayMenu } = module.exports;
  const item = { habit: habit(), records: {} };
  const started = [];
  const ui = { view: {}, startFocus: (h, mode) => started.push([h.name, mode]) };
  const labels = () => Array.from(options, option => option[0]);
  habitMenu(ui, item, {}, true);
  assert.deepEqual(labels(), ["编辑", "开始专注", "打卡样式", "归档", "删除"]);
  const modes = options[1][2];
  assert.deepEqual(Array.from(modes, option => option[0]), ["番茄计时", "正计时"]);
  for (const [, , start] of modes) start();
  assert.deepEqual(started, [["阅读", "pomodoro"], ["阅读", "stopwatch"]]);
  assert.deepEqual(item.records, {});
  habitMenu(ui, item, {});
  assert.deepEqual(labels(), ["编辑", "开始专注", "归档", "删除"]);
  for (const source of [undefined, "tasks", "calendar"]) {
    dayMenu(ui, item, item.habit.start, {}, source);
    assert.equal(labels().filter(label => label === "开始专注").length, 1);
    assert.equal(labels().includes("重置"), source === "calendar");
  }
  habitMenu(ui, { habit: habit({ archived: "2026-12-21" }) }, {}, true);
  assert.ok(!labels().includes("开始专注"));
});

test("a habit edit keeps unrelated cached statistics and updates only the changed habit", async () => {
  const a = vaultFixture().store();
  const one = habit({ order: 1 }), two = habit({ name: "跑步", order: 2 });
  await a.save(one);
  await a.save(two);
  const [before, other] = a.overview("2024-12-16");
  await a.record(one, "2024-12-16", undefined, done);
  const after = a.overview("2024-12-16");
  assert.equal(before.stats.total, 0);
  assert.equal(after[0].stats.total, 1);
  assert.equal(after[1].stats, other.stats);
});

test("monthly habit records survive mixed delivery, resets, backfills and stale device writes", async () => {
  const { files, store, writes, errors } = vaultFixture();
  const a = store(), h = habit();
  await a.save(h);
  const path = "DailyFlow/Habits/" + h.id + "/2024-12.json";
  const month = { version: 1, id: h.id, days: { "2024-12-15": done, "2024-12-16": done } };
  files.set(path, JSON.stringify(month));
  await a.load([path]);
  assert.equal(a.overview("2024-12-16")[0].stats.total, 2);
  await a.record(h, "2024-12-15", done, {});
  assert.equal(writes.length, 2);
  assert.equal(files.get(path), JSON.stringify(month));
  const b = store();
  await b.open();
  assert.equal(b.overview("2024-12-16")[0].stats.total, 1);
  month.days["2024-12-16"] = { ...done, note: "同步" };
  files.set(path, JSON.stringify(month));
  await assert.rejects(a.record(h, "2024-12-16", done, {}), /未覆盖/);
  clearTimeout(a.timer);
  await b.load([path]);
  assert.equal(b.items[0].records["2024-12-16"].note, "同步");
  files.set(path, "{}");
  await b.load([path]);
  assert.equal(errors.length, 1);
  assert.deepEqual(b.items[0].records["2024-12-15"], {});
});

test("monthly handoff keeps the open habit and cached stats until a real edit arrives", async () => {
  const { files, store } = vaultFixture();
  const a = store(), h = habit(), day = "2024-12-15";
  await a.save(h);
  await a.record(h, day, undefined, done);
  const item = a.overview(day)[0];
  let renders = 0;
  a.refresh = () => renders++;
  const base = "DailyFlow/Habits/" + h.id + "/";
  const archive = base + "2024-12.json", single = base + day + ".json";
  files.set(archive, JSON.stringify({ version: 1, id: h.id, days: { [day]: done } }));
  await a.load([archive]);
  files.delete(single);
  await a.load([single]);
  assert.equal(renders, 0);
  assert.equal(a.overview(day)[0], item);
  files.set(single, JSON.stringify({ note: "补记" }));
  await a.load([single]);
  assert.equal(renders, 1);
  assert.equal(a.overview(day)[0].stats.total, 0);
  assert.deepEqual(a.dayRecord(h.id, day), { note: "补记" });
});

const mac = "00000000-0000-4000-8000-000000000001";
const phone = "00000000-0000-4000-8000-000000000002";
const monthlyPath = (device, month = "2024-12") => "DailyFlow/Habits/Monthly/" + month + "-" + device + ".json";

test("one monthly file per device across habits, with a separate file for a new year", async () => {
  const { store, files, writes } = vaultFixture();
  const a = store(mac), h = habit(), other = habit({ name: "跑步" });
  await a.save(h);
  await a.save(other);
  await a.record(h, "2024-12-15", undefined, done);
  await a.record(other, "2024-12-16", undefined, { ...done, note: "日志" });
  await a.record(h, "2024-12-16", undefined, done);
  assert.equal(files.size, 5);
  const b = store(mac);
  await b.open();
  assert.equal(b.byId.get(h.id).stats, undefined);
  assert.equal(b.overview("2024-12-31").find(i => i.habit.id === h.id).stats.total, 2);
  await b.record(h, "2024-12-16", done, done);
  assert.equal(writes.length, 5);
  await b.record(h, "2025-01-01", undefined, done);
  assert.ok(files.has(monthlyPath(mac, "2025-01")));
  assert.equal(b.dayRecord(other.id, "2024-12-16").note, "日志");
});

test("offline device months merge by day in either order, retain both logs and respect resets", async () => {
  const x = vaultFixture(), y = vaultFixture();
  const a = x.store(mac), b = y.store(phone), h = habit();
  await a.save(h);
  await b.save(h);
  const day = "2024-12-15";
  await a.record(h, day, undefined, { ...done, note: "A" });
  await b.record(h, day, undefined, { ...done, note: "B" });
  await a.record(h, "2024-12-16", undefined, done);
  await b.record(h, "2024-12-17", undefined, done);
  x.files.set(monthlyPath(phone), y.files.get(monthlyPath(phone)));
  y.files.set(monthlyPath(mac), x.files.get(monthlyPath(mac)));
  await a.load([monthlyPath(phone)]);
  await b.load([monthlyPath(mac)]);
  assert.deepEqual(a.items[0].records, b.items[0].records);
  assert.equal(a.overview("2024-12-17")[0].stats.total, 3);
  assert.ok(x.files.get(monthlyPath(mac)).includes('"A"'));
  assert.ok(x.files.get(monthlyPath(phone)).includes('"B"'));
  await b.record(h, day, b.dayRecord(h.id, day), {});
  x.files.set(monthlyPath(phone), y.files.get(monthlyPath(phone)));
  await a.load([monthlyPath(phone)]);
  assert.deepEqual(a.dayRecord(h.id, day), {});
  assert.equal(a.overview("2024-12-17")[0].stats.total, 2);
  await a.record(h, day, {}, { ...done, note: "补记" });
  const reopened = x.store(phone);
  await reopened.open();
  assert.equal(reopened.dayRecord(h.id, day).note, "补记");
});

test("old daily records and monthly history stay intact, stale disk edits and broken data are not overwritten", async () => {
  const { store, files, errors } = vaultFixture();
  const a = store(mac), h = habit(), day = "2024-12-15";
  await a.save(h);
  const old = "DailyFlow/Habits/" + h.id + "/2024-12.json";
  files.set(old, JSON.stringify({ version: 1, id: h.id, days: { [day]: done } }));
  await a.load([old]);
  await a.record(h, day, done, {});
  assert.deepEqual(JSON.parse(files.get(old)).days[day], done);
  const peer = store(phone);
  await peer.open();
  await peer.record(h, day, {}, done);
  await assert.rejects(a.record(h, day, {}, { note: "stale" }), /未覆盖/);
  clearTimeout(a.timer);
  await a.load([monthlyPath(phone)]);
  files.set(monthlyPath(mac), "{}");
  await a.load([monthlyPath(mac)]);
  assert.equal(errors.length, 1);
  await assert.rejects(a.record(h, day, done, {}));
  clearTimeout(a.timer);
  assert.equal(files.get(monthlyPath(mac)), "{}");
});

test("a month of 310 check-ins survives restart as a single device file with no repeat writes", async () => {
  const { store, files, writes } = vaultFixture();
  const a = store(mac);
  const habits = Array.from({ length: 10 }, (_, i) => habit({ name: "习惯" + i }));
  for (const h of habits) {
    await a.save(h);
    for (let n = 1; n <= 31; n++) {
      await a.record(h, "2025-01-" + String(n).padStart(2, "0"), undefined, done);
    }
  }
  assert.equal([...files.keys()].filter(p => p.includes("/Monthly/")).length, 1);
  assert.equal(files.size, 13);
  const cold = store(phone);
  await cold.open();
  assert.equal(cold.overview("2025-02-01").length, 10);
  assert.ok(cold.items.every(i => i.stats.total === 31));
  assert.equal(writes.length, 320);
});

const third = "00000000-0000-4000-8000-000000000003";
const testDay = "2024-12-15";
async function offlineGroup(changes = {}) {
  const h = habit({ mode: "auto", goal: 3, step: 1, ...changes });
  const clients = [];
  for (const writer of [mac, phone, third]) {
    const vault = vaultFixture();
    const store = vault.store(writer);
    await store.save(h);
    const read = () => store.dayRecord(h.id, testDay);
    const send = async other => {
      const path = monthlyPath(writer);
      other.files.set(path, vault.files.get(path));
      await other.store.load([path]);
    };
    const write = (action = "add", amount) => {
      const old = read();
      return store.record(h, testDay, old, progress(h, old, action, amount), action);
    };
    const journal = patch => store.record(h, testDay, read(), { ...read(), ...patch }, "journal");
    clients.push({ ...vault, reopen: () => vault.store(writer), h, store, read, send, write, journal });
  }
  return clients;
}

test("one phone plus two PC taps total three regardless of when the phone syncs", async () => {
  for (const syncAfter of [0, 1, 2]) {
    const [pc, mobile, viewer] = await offlineGroup();
    await mobile.write();
    for (let n = 0; n <= 2; n++) {
      if (n === syncAfter) await mobile.send(pc);
      if (n < 2) await pc.write();
    }
    for (let i = 0; i < 5; i++) {
      await pc.send(mobile);
      await mobile.send(pc);
      await mobile.send(viewer);
      await pc.send(viewer);
    }
    for (const client of [pc, mobile, viewer]) {
      assert.deepEqual(client.read(), { status: "done", amount: 3 });
      const cold = client.reopen();
      await cold.open();
      assert.deepEqual(cold.dayRecord(client.h.id, testDay), client.read());
      const stats = cold.overview(testDay)[0].stats;
      assert.equal(stats.total, 1);
      assert.equal(stats.monthStats("2024-12").amount, 3);
    }
    assert.equal(viewer.writes.length, 1);
  }
});

test("three devices including a shared starting count merge fractional increments only once", async () => {
  const [a,b,c] = await offlineGroup({ mode: "manual", goal: 1 });
  await a.write("add", 0.1);
  await a.send(b);
  await a.send(c);
  await a.write("manual", 0.2);
  await b.write("add", 0.3);
  await c.write("add", 0.4);
  await b.send(a); await c.send(a);
  await a.send(c); await b.send(c);
  await c.send(b); await a.send(b);
  for (const x of [a,b,c]) assert.deepEqual(x.read(), { amount: 1, status: "done" });
  await b.write("add", 0.25);
  await b.send(c);
  await c.send(a);
  await b.send(a);
  assert.equal(a.read().amount, 1.25);
});

test("an offline journal, mood and increment coexist without restoring stale progress", async () => {
  const [a,b,c] = await offlineGroup();
  await a.write();
  await a.send(b); await a.send(c);
  await a.journal({ note: "散步" });
  await b.journal({ mood: "laugh" });
  await c.write();
  await b.send(a); await c.send(a);
  assert.deepEqual(a.read(), { amount: 2, status: "partial", note: "散步", mood: "laugh" });
  await a.journal({ note: "", mood: undefined });
  await a.send(b); await c.send(b);
  assert.equal(b.read().note, "");
  assert.equal(b.read().mood, undefined);
  assert.equal(b.read().amount, 2);
});

test("one-tap and complete-all habits do not double count when two devices check in", async () => {
  for (const mode of ["once", "all"]) {
    const [a,b] = await offlineGroup({ mode });
    await a.write(); await b.write();
    await a.send(b); await b.send(a);
    assert.deepEqual(a.read(), { status: "done", amount: 3 });
    assert.deepEqual(b.read(), a.read());
  }
});

function clockForDay(t) {
  const at = hour => new Date(2024, 11, 15, hour).getTime();
  const clock = t.mock.method(Date, "now", () => at(10));
  return hour => clock.mock.mockImplementation(() => at(hour));
}

test("a 15:00 correction replaces the 14:00 tap and retains the offline 16:00 tap", async t => {
  const hour = clockForDay(t);
  for (const [action, expected] of [["set", 3], ["reset", 1], ["skip", 1], ["miss", 1]]) {
    hour(10);
    const [mobile, pc, observer] = await offlineGroup();
    await mobile.write();
    await mobile.send(pc);
    hour(14);
    await pc.write();
    hour(15);
    await mobile.write(action, 2);
    hour(16);
    await pc.write();
    await pc.send(observer);
    await mobile.send(observer);
    await mobile.send(pc);
    await pc.send(mobile);
    for (const client of [mobile, pc, observer]) {
      assert.deepEqual(client.read(), { amount: expected, status: expected === 3 ? "done" : "partial" });
    }
    hour(17);
    await pc.write();
    await pc.send(mobile);
    assert.equal(mobile.read().amount, expected + 1);
  }
});

test("an old offline device with many taps cannot revive reset, skipped, missed or edited amounts", async t => {
  const hour = clockForDay(t);
  for (const [action, value] of [["reset", {}], ["skip", {status:"skip", amount:0}],
    ["miss", {status:"miss", amount:0}], ["set", {status:"partial", amount:1}]]) {
    hour(12);
    const [a,b,c] = await offlineGroup();
    await a.write();
    await a.send(b);
    await a.send(c);
    hour(13);
    for (let i = 0; i < 7; i++) await b.write();
    hour(14);
    await a.write(action, 1);
    hour(15);
    await c.journal({ note: "保留文字" });
    await a.send(b); await c.send(b); await b.send(a); await c.send(a);
    assert.deepEqual(b.read(), { ...value, note: "保留文字" });
    assert.deepEqual(a.read(), b.read());
    const cold = b.reopen();
    await cold.open();
    assert.deepEqual(cold.dayRecord(b.h.id, testDay), b.read());
  }
});

test("same millisecond concurrent taps are distinct and same millisecond corrections converge", async t => {
  clockForDay(t);
  const [a,b,c] = await offlineGroup();
  await Promise.all([a.write(), a.write(), a.write(), b.write()]);
  await a.send(b); await b.send(a);
  assert.equal(a.read().amount, 4);
  await a.write("set", 2); await b.write("reset");
  await a.send(c); await b.send(c); await b.send(a); await a.send(b);
  assert.deepEqual(a.read(), b.read());
  assert.deepEqual(a.read(), c.read());
  await a.write();
  await a.send(b);
  assert.equal(b.read().amount, (c.read().amount || 0) + 1);
});

test("a file arriving during the sync debounce and an open journal do not drop taps", async () => {
  const [a,b] = await offlineGroup();
  await a.write();
  await a.send(b);
  const original = b.read();
  await a.write();
  b.files.set(monthlyPath(mac), a.files.get(monthlyPath(mac)));
  await b.write();
  assert.equal(b.read().amount, 3);
  await b.store.record(b.h, testDay, original, { ...original, note: "编辑中" }, "journal");
  assert.deepEqual(b.read(), { amount: 3, status: "done", note: "编辑中" });
  await b.journal({ note: "新日志" });
  await assert.rejects(b.store.record(b.h, testDay, original, { ...original, note: "旧草稿" }, "journal"), /未覆盖/);
  clearTimeout(b.store.timer);
  assert.equal(b.read().note, "新日志");
});

test("1.7.1 snapshots serve as a single starting amount and are never rewritten on open", async () => {
  const [a,b] = await offlineGroup();
  for (const client of [a,b]) {
    for (const device of [mac, phone]) {
      const entry = { revision: device === mac ? 2 : 1, time: 1000, value: { amount: 1, status: "partial", note: "原日志" } };
      client.files.set(monthlyPath(device), JSON.stringify({version: 1, month:"2024-12",
        entries: { [client.h.id + "/" + testDay]: entry } }));
    }
    await client.store.load([monthlyPath(mac), monthlyPath(phone)]);
    assert.equal(client.read().amount, 1);
    assert.equal(client.writes.length, 1);
    await client.write();
  }
  await a.send(b); await b.send(a);
  assert.deepEqual(a.read(), { amount: 3, status: "done", note: "原日志" });
  assert.deepEqual(a.read(), b.read());
});

test("log-only edits preserve historical status after a goal change and bad increments never overwrite good data", async () => {
  const [a,b] = await offlineGroup();
  await a.write();
  await a.send(b);
  const edited = { ...a.h, goal: 1 };
  await a.store.save(edited, a.h);
  const before = a.read();
  await a.store.record(edited, testDay, before, { ...before, mood:"laugh" }, "journal");
  assert.equal(a.read().status, "partial");
  const bad = JSON.parse(a.files.get(monthlyPath(mac)));
  bad.entries[a.h.id + "/" + testDay].merge.adds[0].amount = -1;
  b.files.set(monthlyPath(mac), JSON.stringify(bad));
  await b.store.load([monthlyPath(mac)]);
  assert.equal(b.errors.length, 1);
  assert.deepEqual(b.read(), before);
});

test("a replay of an older month cannot undo a synced reset or bring back cleared text", async () => {
  const [a,b] = await offlineGroup();
  await a.write();
  await a.journal({ note: "旧" });
  const path = monthlyPath(mac), stale = a.files.get(path);
  await a.write("reset");
  await a.journal({ note: "" });
  await a.send(b);
  b.files.set(path, stale);
  await b.store.load([path]);
  assert.deepEqual(b.read(), { note: "" });
  await a.send(b);
  assert.deepEqual(b.read(), { note: "" });
});

test("negative or zero manual adds cannot subtract an existing check-in", () => {
  const h = habit({ mode: "manual", goal: 5 });
  for (const action of ["add", "manual"]) {
    for (const n of [0, -1]) assert.throws(() => progress(h, { amount: 3 }, action, n), /大于零/);
  }
});

test("a stale offline edit cannot silently replace the same progress with a malformed event list", async () => {
  const [a,b] = await offlineGroup();
  await a.write();
  await a.send(b);
  const path = monthlyPath(mac), bad = JSON.parse(a.files.get(path));
  bad.entries[a.h.id + "/" + testDay].merge.adds = [];
  b.files.set(path, JSON.stringify(bad));
  await b.store.load([path]);
  assert.equal(b.read().amount, 1);
  assert.equal(b.errors.length, 1);
});

test("a mood-only form submitting an untouched blank note preserves an offline text edit", async t => {
  const hour = clockForDay(t);
  const [a,b] = await offlineGroup();
  hour(11);
  await a.journal({ note: "手机日志" });
  hour(12);
  await b.journal({ note: "", mood: "laugh" });
  await a.send(b); await b.send(a);
  assert.deepEqual(a.read(), { note: "手机日志", mood: "laugh" });
  assert.deepEqual(a.read(), b.read());
});
