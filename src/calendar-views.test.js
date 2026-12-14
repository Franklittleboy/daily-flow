const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("calendar views keep accepted month and week behavior", () => {
  assert.match(source, /core\.formatLunarDay\(cell\.date\)/);
  assert.match(source, /getVisibleMonthTaskCount\(/);
  assert.match(source, /daily-flow-day-overflow-row/);
  assert.match(source, /daily-flow-more-button/);
  assert.match(source, /openMonthDayList\(cell\.date\)/);
  assert.match(source, /renderMonthDayList\(main\)/);
  assert.match(source, /positionMonthDayListCard\(/);
  assert.match(source, /resetCalendarViewport\(/);
  assert.match(source, /getSlidingMonthCells\(/);
  assert.match(source, /clearCalendarSnapTimer\("week"\)/);
  assert.match(source, /clearCalendarSnapTimer\("month"\)/);
  assert.match(source, /getSlidingWeekPanels\(/);
  assert.match(source, /getVisibleWeekDays\(anchorDate\)/);
  assert.match(source, /tasksForDate\(date\)[\s\S]*Number\(a\.completed\) - Number\(b\.completed\)/s);
  assert.match(source, /weekdayLabels\(\)/);
  assert.match(source, /daily-flow-week-all-day/);
  assert.match(source, /daily-flow-week-resizer/);
  assert.match(source, /for \(let hour = 0; hour < 24; hour \+= 1\)/);
  assert.match(source, /timeScroll\.scrollTop = 8 \* 64/);
  assert.match(styles, /\.daily-flow-calendar-task\.is-todo/);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-more-button/);
  assert.match(styles, /\.daily-flow-month-day-list-card/);
  assert.match(styles, /\.daily-flow-week-viewport/);
  assert.match(styles, /\.daily-flow-month-viewport/);
  assert.match(styles, /\.daily-flow-day-overflow-row/);
  assert.doesNotMatch(source, /daily-flow-week-index/);
});

test("quarter-hour drops keep the event identity and duration and reject a range crossing midnight", () => {
  const { scheduleAt } = require("./calendar-layout");
  const existing = { start: "10:20", end: "11:05", zone: "Asia/Shanghai", key: "original" };
  assert.deepEqual(scheduleAt(existing, 552), { ...existing, start: "09:15", end: "10:00" });
  assert.deepEqual(scheduleAt(null, 60), { start: "01:00", end: "" });
  assert.equal(scheduleAt(existing, 1425), null);
});

test("overlapping focus sessions and appointments share a day column and free it after the overlap", () => {
  const { timedEntries, focusByDate } = require("./calendar-layout");
  const tasks = [
    { id: "a", title: "会议", schedule: { start: "10:15", end: "10:45" } },
    { id: "b", title: "电话", schedule: { start: "11:00" } },
    { id: "c", title: "全天" }
  ];
  const focusSessions = [{ taskId: "a", startedAt: "2026-12-14T10:00:00", endedAt: "2026-12-14T10:30:00" }];
  const sessions = focusByDate({ tasks, focusSessions }).get("2026-12-14");
  assert.equal(sessions[0].title, "会议");
  const entries = timedEntries(tasks, sessions);
  assert.deepEqual(entries.map(e => [e.column, e.columns]), [[0, 2], [1, 2], [0, 1]]);
});

test("free focus is counted once per session per day, outside timed lanes and task colors", () => {
  const { timedEntries, focusByDate } = require("./calendar-layout");
  const tasks = [{ id: "a", title: "自由专注", completed: true }, { id: "b", title: "报告" }];
  const session = { startedAt: "2026-12-14T10:00:00", actualMinutes: 10 };
  const focusSessions = [session, { ...session, mode: "stopwatch" }, { ...session, mode: "break" },
    { ...session, taskId: "a" }, { ...session, allocations: [{ taskId: null }, { taskId: "b" }] },
    { ...session, startedAt: "2026-12-15T08:00:00" }];
  const days = focusByDate({ tasks, focusSessions });
  const monday = days.get("2026-12-14");
  assert.equal(monday.length, 3);
  assert.equal(monday[0].freeSessions.length, 2);
  assert.equal(days.get("2026-12-15")[0].freeSessions.length, 1);
  assert.deepEqual(timedEntries([], monday).map(e => [e.title, e.completed]), [["自由专注", true], ["报告", false]]);
});
