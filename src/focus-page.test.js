const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");
const { trendSeries, trendWindow, zoomRange } = require("./focus-trend");

test("trend includes partial time, empty days, and only recorded local dates", () => {
  const now = new Date(2027, 0, 3, 9);
  const sessions = [
    { startedAt: new Date(2026, 11, 27, 23, 50), actualMinutes: 10 },
    { startedAt: new Date(2026, 11, 28, 0, 1), actualMinutes: 20, completed: false },
    { startedAt: now, actualMinutes: 25, completed: true },
    { startedAt: now, actualMinutes: 11, mode: "stopwatch" },
    { startedAt: new Date(2027, 0, 4), actualMinutes: 55 },
    { startedAt: "invalid", actualMinutes: 20 }
  ];
  const series = trendSeries(sessions, "day", "monday", now);
  const latest = trendWindow(series, 7, -3);
  assert.deepEqual(latest.bars.map(b => b.minutes), [20, 0, 0, 0, 0, 0, 36]);
  assert.equal(latest.average, 8);
  assert.equal(latest.offset, 0);
  const earliest = trendWindow(series, 7, 100);
  assert.equal(earliest.offset, 1);
  assert.equal(earliest.bars[0].minutes, 10);
  assert.equal(trendWindow(trendSeries([], "day"), 30, 8).average, 0);
});

test("weekly trend ends on the last complete week and follows week start across years", () => {
  const now = new Date(2027, 0, 4);
  const sessions = [2, 3, 4].map(day => ({ startedAt: new Date(2027, 0, day), actualMinutes: day * 10 }));
  for (const [weekStart, total, end] of [["monday", 50, 3], ["sunday", 20, 2]]) {
    const view = trendWindow(trendSeries(sessions, "week", weekStart, now), 8, 0);
    assert.equal(view.bars.length, 8);
    assert.equal(view.bars.at(-1).minutes, total);
    assert.equal(view.bars.at(-1).end.getDate(), end);
    assert.equal(view.bars.at(-1).start.getFullYear(), 2026);
    assert.equal(view.average, Math.round(total / 8));
  }
});

test("zoom preserves the date under the gesture within half a slot and respects scale limits", () => {
  for (const [unit, levels] of [["day", [7, 14, 30]], ["week", [4, 8, 12]]]) {
    let current = { size: levels[0], offset: 60 };
    assert.deepEqual(zoomRange(unit, current, -1, 0), current);
    for (const size of levels.slice(1)) {
      const next = zoomRange(unit, current, 1, 0.25);
      assert.equal(next.size, size);
      assert.ok(Math.abs(next.offset + size * 0.75 - current.offset - current.size * 0.75) <= 0.5);
      current = next;
    }
    assert.deepEqual(zoomRange(unit, current, 1, 1), current);
    assert.equal(zoomRange(unit, current, -1, 1).offset, current.offset);
  }
});

test("daily counts include complete countdowns once on their local end date", () => {
  const core = require("./core");
  const session = {
    startedAt: new Date(2026, 11, 31, 23, 35).toISOString(),
    endedAt: new Date(2027, 0, 1, 0, 20).toISOString(),
    completed: true, plannedMinutes: 45, actualMinutes: 45
  };
  const data = core.normalizeData({ focusSessions: [
    session,
    { ...session, mode: "pomodoro", allocations: [{ seconds: 600 }, { seconds: 2100 }] },
    { ...session, completed: false },
    { ...session, mode: "stopwatch" },
    { ...session, mode: "break" },
    { ...session, endedAt: "invalid" }
  ] });
  const { byDate, total } = core.countPomodoros(data.focusSessions);
  assert.equal(total, 2);
  assert.deepEqual([...byDate], [["2027-01-01", 2]]);
});

test("overview includes partial and stopwatch minutes across seven local dates without trimming the calendar", () => {
  const core = require("./core");
  const now = new Date(2027, 0, 2, 12);
  function session(offset, actualMinutes, completed = true, mode = "pomodoro") {
    const start = core.addDays(now, offset);
    return { startedAt: start.toISOString(), endedAt: new Date(+start + actualMinutes * 60000).toISOString(),
      completed, mode, actualMinutes };
  }
  const { byDate, ...stats } = core.focusOverview([
    session(-7, 25), session(-6, 45), session(0, 25), session(0, 8, false),
    session(0, 12, false, "stopwatch"), session(1, 25),
    { ...session(-1, 25), endedAt: new Date(2027, 0, 2, 0, 10).toISOString(),
      startedAt: new Date(2027, 0, 1, 23, 45).toISOString() }
  ], now);
  assert.deepEqual(stats, { todayCount: 2, todayMinutes: 45, weekCount: 3, weekMinutes: 115 });
  assert.equal(byDate.get("2026-12-26"), 1);
  assert.equal(core.focusOverview([], now).weekMinutes, 0);
});

test("expanded focus trend uses the same range without replacing the page navigation", () => {
  assert.match(source, /if \(this\.focusTrend\?\.expanded\)[\s\S]*?this\.renderTrendPanel\(expanded\);\s*return;/);
  assert.match(source, /this\.focusTrend\.expanded = !expanded/);
  assert.match(source, /this\.renderTrendPanel\(section\)/);
  assert.match(source, /event\.key === "Escape"\) toggle\.click\(\)/);
});

test("focus page keeps accepted layout, task binding, and active-time accounting", () => {
  assert.match(source, /番茄专注/);
  assert.match(source, /daily-flow-focus-task-binding/);
  assert.match(source, /自由专注/);
  assert.match(source, /this\.plugin\.focusTimer\.end\(completed\)/);
  assert.match(source, /core\.createFocusSession\(this\.data, session\)/);
  assert.match(source, /new FocusTimerController/);
  assert.match(source, /this\.plugin\.focusTimer/);
  assert.doesNotMatch(source, /this\.focus\.intervalId/);
  assert.match(styles, /\.daily-flow-focus-layout\s*{/);
  assert.match(styles, /\.daily-flow-focus-task-binding\s*{/);
});

test("desktop focus starts inside the plugin without pairing or launching an external app", () => {
  assert.match(source, /new DesktopFocusDisplay/);
  assert.match(source, /await this\.plugin\.focusTimer\.start\(/);
  assert.doesNotMatch(source, /dailyflow-companion|FocusCompanionBridge|launchForFocus/);
});

test("Mac menu agenda uses the shared task store and leaves the running session intact", async () => {
  const core = require("./core");
  const { MacFocusMenu } = require("./mac-focus-menu");
  const { FocusTimerController } = require("./focus-timer-controller");
  let data = core.createEmptyData();
  let payload;
  const timer = new FocusTimerController();
  const started = await timer.start({ mode: "pomodoro" });
  const menu = new MacFocusMenu({
    timer,
    getData: () => data,
    setData: async next => { data = next; }
  });
  menu.panel = { webContents: { executeJavaScript: async code => {
    require("node:vm").runInNewContext(code, { window: { paintFocus: (_snapshot, next) => { payload = next; } } });
  } } };

  assert.equal(await menu.handleAgendaAction({ kind: "addTask", title: "样例任务", dueDate: "2026-12-11" }), true);
  const [task] = data.tasks;
  assert.equal(task.dueDate, "2026-12-11");
  await assert.rejects(menu.handleAgendaAction({ kind: "addTask", title: "无效日期", dueDate: "2026-02-30" }));
  assert.equal(data.tasks.length, 1);

  await menu.handleAgendaAction({ kind: "completeTask", taskId: task.id, completed: true });
  await menu.paint(timer.snapshot());
  assert.equal(payload.tasks[0].completed, true);
  assert.equal(payload.calendar.cells.length, 42);
  const shownMonth = payload.calendar.label;
  await menu.handleAgendaAction({ kind: "month", step: -1 });
  await menu.paint(timer.snapshot());
  assert.notEqual(payload.calendar.label, shownMonth);
  assert.equal(timer.snapshot().activeFocus.sessionId, started.activeFocus.sessionId);
});

test("expanded month and day preview share ordered local details without inflating the tomato count", () => {
  const core = require("./core");
  const session = { startedAt: "2026-12-14T10:05:00", endedAt: "2026-12-14T10:30:00",
    actualMinutes: 25, completed: true, mode: "pomodoro", taskId: "a" };
  const focusSessions = [
    session, { ...session, mode: "break" },
    { ...session, startedAt: "2026-12-14T09:00:00", mode: "stopwatch", taskId: null },
    { ...session, completed: false, startedAt: "2026-12-14T11:00:00", actualMinutes: 3,
      allocations: [{taskTitle: "甲"}, {taskTitle: "乙"}, {taskTitle: "甲"}] },
    { ...session, startedAt: "invalid", completed: false },
    { ...session, startedAt: "2026-11-30T23:55:00", completed: false }
  ];
  const days = core.focusMonthDetails({ tasks: [{ id: "a", title: "报告" }], focusSessions }, 2026, 11);
  assert.equal(days.size, 1);
  assert.deepEqual(days.get("2026-12-14"), [
    { time: "09:00", title: "自由专注", minutes: 25 },
    { time: "10:05", title: "报告", minutes: 25 },
    { time: "11:00", title: "甲、乙", minutes: 3 }
  ]);
  assert.equal(core.countPomodoros(focusSessions).total, 1);
  assert.match(source, /this\.appendPomodoroDetails\(popup, entries\)/);
  assert.match(source, /this\.appendPomodoroDetails\(day, entries\)/);
});
