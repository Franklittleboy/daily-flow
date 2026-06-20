const assert = require("node:assert/strict");
const test = require("node:test");

const { FocusCompanionBridge } = require("./focus-companion-bridge");

class FakeSocket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    this.listeners = new Map();
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) {
      this.listeners.set(type, new Set());
    }
    this.listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  send(value) {
    this.sent.push(JSON.parse(value));
  }

  close() {
    this.closed = true;
  }

  emit(type, event = {}) {
    for (const listener of this.listeners.get(type) || []) {
      listener(event);
    }
  }
}

function createController() {
  const listeners = new Set();
  const calls = [];
  let snapshot = {
    activeFocus: {
      sessionId: "focus-active-1",
      revision: 3,
      mode: "pomodoro",
      status: "running",
      taskId: null,
      taskTitle: "自由专注",
      plannedSeconds: 1500,
      pausedSeconds: 0,
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: null,
      updatedAt: "2026-06-20T01:00:00.000Z"
    },
    displaySeconds: 1200,
    formattedDisplay: "20:00",
    isRunning: true,
    isPaused: false
  };
  return {
    calls,
    setSnapshot(value) {
      snapshot = value;
      for (const listener of listeners) {
        listener(snapshot);
      }
    },
    snapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    async pause(now, expected) {
      calls.push(["pause", expected]);
    },
    async resume(now, expected) {
      calls.push(["resume", expected]);
    },
    async end(completed, now, expected) {
      calls.push(["end", completed, expected]);
    }
  };
}

function createBridge(overrides = {}) {
  const sockets = [];
  const statuses = [];
  const opened = [];
  const timers = [];
  const controller = overrides.controller || createController();
  const bridge = new FocusCompanionBridge({
    controller,
    token: overrides.token || "a".repeat(64),
    pluginVersion: overrides.pluginVersion || "0.6.0",
    WebSocketImpl: overrides.WebSocketImpl || class extends FakeSocket {
      constructor(url) {
        super(url);
        sockets.push(this);
      }
    },
    openExternal: overrides.openExternal || (async (url) => {
      opened.push(url);
    }),
    activateFocusView: overrides.activateFocusView || (async () => {
      controller.calls.push(["open"]);
    }),
    setTimeoutImpl: overrides.setTimeoutImpl || ((fn, delay) => {
      const handle = { fn, delay };
      timers.push(handle);
      return handle;
    }),
    clearTimeoutImpl: overrides.clearTimeoutImpl || ((handle) => {
      handle.cleared = true;
    }),
    onStatus: (status) => statuses.push(status)
  });
  return { bridge, controller, sockets, statuses, opened, timers };
}

test("bridge connects to localhost and sends authenticated hello first", async () => {
  const { bridge, sockets } = createBridge();
  bridge.connect();

  assert.equal(sockets.length, 1);
  assert.equal(sockets[0].url, "ws://127.0.0.1:47321");

  sockets[0].emit("open");

  assert.equal(sockets[0].sent[0].type, "hello");
  assert.equal(sockets[0].sent[0].payload.token, "a".repeat(64));
  assert.equal(sockets[0].sent[0].payload.pluginVersion, "0.6.0");
});

test("controller updates send full state only after hello succeeds", async () => {
  const { bridge, controller, sockets } = createBridge();
  bridge.connect();
  sockets[0].emit("open");

  controller.setSnapshot({
    activeFocus: {
      sessionId: "focus-active-1",
      revision: 4,
      mode: "pomodoro",
      status: "paused",
      taskId: null,
      taskTitle: "自由专注",
      plannedSeconds: 1500,
      pausedSeconds: 10,
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: "2026-06-20T01:10:00.000Z",
      updatedAt: "2026-06-20T01:10:00.000Z"
    },
    displaySeconds: 900,
    formattedDisplay: "15:00",
    isRunning: false,
    isPaused: true
  });

  assert.equal(sockets[0].sent.at(-1).type, "state");
  assert.equal(sockets[0].sent.at(-1).payload.snapshot.displaySeconds, 900);
});

test("valid pause resume and end commands call the controller with expected state", async () => {
  const { bridge, controller, sockets } = createBridge();
  bridge.connect();
  sockets[0].emit("open");

  sockets[0].emit("message", {
    data: JSON.stringify({
      protocolVersion: 1,
      type: "pause",
      requestId: "pause-1",
      payload: { sessionId: "focus-active-1", revision: 3 }
    })
  });
  sockets[0].emit("message", {
    data: JSON.stringify({
      protocolVersion: 1,
      type: "resume",
      requestId: "resume-1",
      payload: { sessionId: "focus-active-1", revision: 3 }
    })
  });
  sockets[0].emit("message", {
    data: JSON.stringify({
      protocolVersion: 1,
      type: "end",
      requestId: "end-1",
      payload: { sessionId: "focus-active-1", revision: 3, completed: false }
    })
  });

  await Promise.resolve();

  assert.deepEqual(controller.calls, [
    ["pause", { sessionId: "focus-active-1", revision: 3 }],
    ["resume", { sessionId: "focus-active-1", revision: 3 }],
    ["end", false, { sessionId: "focus-active-1", revision: 3 }]
  ]);
});

test("stale commands receive command-result and current state", async () => {
  const { bridge, sockets } = createBridge();
  bridge.connect();
  sockets[0].emit("open");

  sockets[0].emit("message", {
    data: JSON.stringify({
      protocolVersion: 1,
      type: "pause",
      requestId: "pause-1",
      payload: { sessionId: "other", revision: 3 }
    })
  });

  await Promise.resolve();

  assert.equal(sockets[0].sent.at(-2).type, "command-result");
  assert.equal(sockets[0].sent.at(-2).payload.ok, false);
  assert.equal(sockets[0].sent.at(-2).payload.error.code, "session_mismatch");
  assert.equal(sockets[0].sent.at(-1).type, "state");
});

test("failed connections back off with 1 2 5 10 and 30 second delays", async () => {
  const { bridge, sockets, timers } = createBridge();
  bridge.connect();

  for (let index = 0; index < 5; index += 1) {
    sockets[index].emit("error", {});
    sockets[index].emit("close", {});
    timers[index].fn();
  }

  assert.deepEqual(timers.map((timer) => timer.delay), [1000, 2000, 5000, 10000, 30000]);
});

test("launchForFocus opens the companion once per session and destroy cleans up", async () => {
  const { bridge, sockets, opened, timers } = createBridge();
  bridge.connect();
  sockets[0].emit("open");

  await bridge.launchForFocus("focus-active-1");
  await bridge.launchForFocus("focus-active-1");
  await bridge.launchForFocus("focus-active-2");

  assert.deepEqual(opened, [
    "dailyflow-companion://show",
    "dailyflow-companion://show"
  ]);

  bridge.destroy();

  assert.equal(sockets[0].closed, true);
  for (const timer of timers) {
    assert.notEqual(timer.cleared, false);
  }
});
