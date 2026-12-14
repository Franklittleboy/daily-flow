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

test("mobile week layout is local, and swipes move a full week without hijacking vertical scroll", () => {
  const { runInNewContext } = require("node:vm");
  const core = require("./core");
  const pluginModule = { exports: {} };
  runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, Date,
    require: name => name === "obsidian" ? {
      Platform: { isMobile: true }, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const plugin = { data: core.createEmptyData(), app: { loadLocalStorage: () => null } };
  const view = new pluginModule.exports.View({}, plugin);
  assert.equal(view.mobileWeekTimeline, false);
  plugin.app.loadLocalStorage = key => key === "daily-flow-week-layout" ? "timeline" : null;
  assert.equal(new pluginModule.exports.View({}, plugin).mobileWeekTimeline, true);
  view.render = () => {};
  view.calendarMode = "week";
  view.anchorDate = new Date(2026, 11, 28);
  const listeners = {};
  view.bindWeekSwipe({ addEventListener: (type, listener) => { listeners[type] = listener; } });
  const swipe = (dx, dy, cancel = false) => {
    const end = { clientX: 150 + dx, clientY: 230 + dy };
    listeners.touchstart({ touches: [{ clientX: 150, clientY: 230 }], target: { closest: () => null } });
    listeners.touchmove({ touches: [end], stopPropagation() {} });
    if (cancel) listeners.touchcancel();
    listeners.touchend({ changedTouches: [end], stopPropagation() {} });
    return core.formatLocalDate(view.anchorDate);
  };
  assert.equal(swipe(-75, 8), "2027-01-04");
  assert.equal(swipe(24, 0), "2027-01-04");
  assert.equal(swipe(50, -90), "2027-01-04");
  assert.equal(swipe(80, 0, true), "2027-01-04");
  assert.equal(swipe(60, 4), "2026-12-28");
  assert.match(source, /this\.section === "calendar" && this\.calendarMode === "week"[\s\S]*?切换到两列周览/);
  assert.match(source, /row\.setAttribute\("aria-pressed", String\(first === days\[0\]\)\)/);
  assert.match(styles, /\.daily-flow-week-overview\s*{[^}]*grid-template-columns: repeat\(2,/);
});
