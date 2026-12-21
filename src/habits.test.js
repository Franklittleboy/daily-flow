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
  const write = (path, text) => { files.set(path, text); writes.push(path); };
  const vault = {
    getAbstractFileByPath(path) {
      if (path === "DailyFlow/Habits") return { children: [...files.keys()].map(path => ({ path })) };
      return files.has(path) ? { path } : null;
    },
    read: async file => files.get(file.path),
    createFolder: async path => assert.match(path, /^DailyFlow\/Habits/),
    create: async (path, text) => { assert.ok(!files.has(path)); write(path, text); },
    process: async (file, fn) => write(file.path, fn(files.get(file.path)))
  };
  return { files, writes, errors, store: () => new HabitStore(vault, () => {}, e => errors.push(e)) };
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
