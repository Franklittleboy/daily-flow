const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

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
