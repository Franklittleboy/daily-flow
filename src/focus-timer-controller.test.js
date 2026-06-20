const assert = require("node:assert/strict");
const test = require("node:test");

const {
  FocusTimerController,
  activeSeconds,
  displaySeconds,
  formatSeconds,
  isPomodoroComplete
} = require("./focus-timer-controller");

function at(value) {
  return new Date(value);
}

function createController(overrides = {}) {
  const persisted = [];
  const sessions = [];
  const controller = new FocusTimerController({
    activeFocus: overrides.activeFocus ?? null,
    defaultFocusMinutes: overrides.defaultFocusMinutes ?? 25,
    now: overrides.now ?? (() => at("2026-06-20T01:00:00.000Z")),
    createId: overrides.createId ?? (() => "focus-active-1"),
    persistActiveFocus: overrides.persistActiveFocus ?? (async (activeFocus) => {
      persisted.push(activeFocus ? { ...activeFocus } : null);
    }),
    recordSession: overrides.recordSession ?? (async (session) => {
      sessions.push({ ...session });
    })
  });

  return { controller, persisted, sessions };
}

test("helpers derive active and display seconds from timestamp-based focus state", () => {
  const running = {
    sessionId: "focus-active-1",
    mode: "pomodoro",
    status: "running",
    taskId: null,
    taskTitle: "自由专注",
    startedAt: "2026-06-20T01:00:00.000Z",
    pausedAt: null,
    pausedSeconds: 300,
    plannedSeconds: 1500,
    revision: 3,
    updatedAt: "2026-06-20T01:15:00.000Z"
  };
  const paused = {
    ...running,
    status: "paused",
    pausedAt: "2026-06-20T01:20:00.000Z",
    updatedAt: "2026-06-20T01:20:00.000Z"
  };

  assert.equal(activeSeconds(running, at("2026-06-20T01:25:00.000Z")), 1200);
  assert.equal(activeSeconds(paused, at("2026-06-20T01:25:00.000Z")), 900);
  assert.equal(displaySeconds(running, at("2026-06-20T01:25:00.000Z")), 300);
  assert.equal(displaySeconds({ ...running, mode: "stopwatch" }, at("2026-06-20T01:25:00.000Z")), 1200);
  assert.equal(formatSeconds(65), "01:05");
  assert.equal(isPomodoroComplete(running, at("2026-06-20T01:30:00.000Z")), true);
});

test("controller persists pomodoro transitions and records one completed session", async () => {
  const { controller, persisted, sessions } = createController();

  await controller.start({ mode: "pomodoro", taskId: null, taskTitle: "自由专注" });
  assert.equal(controller.snapshot().displaySeconds, 1500);

  await controller.pause(at("2026-06-20T01:10:00.000Z"));
  assert.equal(controller.snapshot().activeFocus.status, "paused");

  await controller.resume(at("2026-06-20T01:15:00.000Z"));
  assert.equal(controller.snapshot(at("2026-06-20T01:20:00.000Z")).displaySeconds, 600);

  await controller.end(false, at("2026-06-20T01:20:00.000Z"));

  assert.equal(persisted.length, 4);
  assert.equal(persisted[0].status, "running");
  assert.equal(persisted[1].status, "paused");
  assert.equal(persisted[2].revision, 3);
  assert.equal(persisted[3], null);
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].actualMinutes, 15);
  assert.equal(sessions[0].completed, false);
  assert.equal(controller.snapshot().activeFocus, null);
});

test("controller derives stopwatch display and restores a paused session", async () => {
  const { controller } = createController({
    activeFocus: {
      sessionId: "focus-active-restore",
      mode: "stopwatch",
      status: "paused",
      taskId: "task-1",
      taskTitle: "Write docs",
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: "2026-06-20T01:12:00.000Z",
      pausedSeconds: 120,
      plannedSeconds: 1500,
      revision: 4,
      updatedAt: "2026-06-20T01:12:00.000Z"
    }
  });

  const snapshot = controller.snapshot(at("2026-06-20T01:20:00.000Z"));
  assert.equal(snapshot.activeFocus.status, "paused");
  assert.equal(snapshot.displaySeconds, 600);
  assert.equal(snapshot.activeFocus.taskId, "task-1");
});

test("tick auto-completes a pomodoro exactly once", async () => {
  const { controller, persisted, sessions } = createController({
    activeFocus: {
      sessionId: "focus-active-1",
      mode: "pomodoro",
      status: "running",
      taskId: null,
      taskTitle: "自由专注",
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: null,
      pausedSeconds: 0,
      plannedSeconds: 1500,
      revision: 1,
      updatedAt: "2026-06-20T01:00:00.000Z"
    }
  });

  await Promise.all([
    controller.tick(at("2026-06-20T01:25:00.000Z")),
    controller.tick(at("2026-06-20T01:25:01.000Z"))
  ]);

  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].completed, true);
  assert.equal(persisted.at(-1), null);
});

test("controller rejects invalid transitions and stale expected revisions", async () => {
  const { controller } = createController();

  await assert.rejects(() => controller.pause(), /No active focus session/);

  await controller.start({ mode: "pomodoro", taskId: null, taskTitle: "自由专注" });

  await assert.rejects(() => controller.start({ mode: "pomodoro", taskId: null, taskTitle: "自由专注" }), /already active/i);
  await assert.rejects(
    () => controller.pause(at("2026-06-20T01:05:00.000Z"), { sessionId: "focus-active-1", revision: 2 }),
    /stale focus revision/i
  );
  await assert.rejects(
    () => controller.pause(at("2026-06-20T01:05:00.000Z"), { sessionId: "other", revision: 1 }),
    /stale focus session/i
  );
});

test("controller keeps prior state when persistence rejects", async () => {
  const { controller } = createController({
    activeFocus: {
      sessionId: "focus-active-1",
      mode: "pomodoro",
      status: "running",
      taskId: null,
      taskTitle: "自由专注",
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: null,
      pausedSeconds: 0,
      plannedSeconds: 1500,
      revision: 1,
      updatedAt: "2026-06-20T01:00:00.000Z"
    },
    persistActiveFocus: async () => {
      throw new Error("persist failed");
    }
  });

  await assert.rejects(() => controller.pause(at("2026-06-20T01:05:00.000Z")), /persist failed/);

  const snapshot = controller.snapshot(at("2026-06-20T01:05:00.000Z"));
  assert.equal(snapshot.activeFocus.status, "running");
  assert.equal(snapshot.activeFocus.revision, 1);
  assert.equal(snapshot.displaySeconds, 1200);
});
