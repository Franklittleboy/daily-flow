const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { runInNewContext } = require("node:vm");
const { DesktopFocusDisplay } = require("./desktop-focus-display");

const { MacFocusMenu } = require("./mac-focus-menu");

function reading(text, sessionId = "session-1") {
  return { activeFocus: { sessionId, status: "running", mode: "pomodoro", plannedSeconds: 1500 },
    displaySeconds: 2, formattedDisplay: text, taskTitle: "自由专注" };
}

test("menu bar follows the session, skips unchanged readings and remains available after completion until explicitly exited", () => {
  const titles = [];
  let destroyed = 0;
  class Tray extends EventEmitter {
    setTitle(text) { titles.push(text); }
    isDestroyed() { return false; }
    destroy() { destroyed++; }
  }
  const nativeImage = {
    createFromDataURL(url) {
      assert.match(url, /^data:image\/png;base64,/);
      return { resize: ({ height }) => { assert.equal(height, 18); return {}; } };
    }
  };
  const display = new MacFocusMenu({
    getElectron: () => ({ remote: { Tray, nativeImage } }),
    onError: assert.fail
  });
  display.update({ activeFocus: null });
  assert.equal(display.tray, null);
  display.update(reading("24:59"));
  display.update(reading("24:59"));
  display.update(reading("24:58"));
  display.update({ activeFocus: null });
  display.update(reading("00:01", "stopwatch"));
  display.close();
  display.update(reading("00:02", "stopwatch"));
  assert.equal(display.tray, null);
  display.update(reading("25:00", "next"));
  display.close();
  assert.deepEqual(titles, ["24:59", "24:58", "", "00:01", "25:00"]);
  assert.equal(destroyed, 2);
});

test("only the current window appears, and dismissing it lasts until the next session", async () => {
  const windows = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.writes = [];
      this.webContents = { executeJavaScript: (script) => {
        if (script === "window.nextFocusAction()") return new Promise(() => {});
        this.writes.push(script);
        return Promise.resolve();
      } };
      windows.push(this);
    }
    removeMenu() {}
    setTitle() {}
    loadURL() { return new Promise((resolve) => { this.finishLoad = resolve; }); }
    showInactive() { this.visible = true; }
    isDestroyed() { return this.closed; }
    destroy() { this.closed = true; this.emit("closed"); }
  }
  const display = new DesktopFocusDisplay({
    getElectron: () => ({ remote: { BrowserWindow } }), getIcon: () => null, onError: assert.fail
  });
  display.update(reading("25:00", "old"));
  display.update(reading("00:00"));
  display.update(reading("00:02"));
  const [old, current] = windows;
  old.finishLoad();
  current.finishLoad();
  await new Promise(setImmediate);
  assert.equal(old.closed, true);
  assert.equal(old.visible, undefined);
  assert.equal(current.visible, true);
  assert.equal(current.options.alwaysOnTop, true);
  assert.equal(current.options.webPreferences.backgroundThrottling, false);
  assert.match(current.writes[0], /"time":"00:02"/);
  current.destroy();
  display.update(reading("00:03"));
  assert.equal(windows.length, 2);
  display.update(reading("25:00", "next"));
  assert.equal(windows.length, 3);
  display.close();
  assert.equal(windows[2].closed, true);
});

async function windowsClock() {
  let now = Date.UTC(2026, 11, 24, 10);
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.top = options.alwaysOnTop;
      this.visible = false;
      this.checks = this.raises = this.repairs = 0;
      this.webContents = { executeJavaScript: script =>
        script === "window.nextFocusAction()" ? new Promise(() => {}) : Promise.resolve() };
    }
    removeMenu() {}
    async loadURL() {}
    showInactive() { this.visible = true; }
    isVisible() { return this.visible; }
    isDestroyed() { return this.closed; }
    destroy() { this.closed = true; this.emit("closed"); }
    isAlwaysOnTop() { this.checks++; return this.top; }
    setAlwaysOnTop(value) {
      this.repairs++;
      this.top = value;
      this.emit("always-on-top-changed", {}, value);
    }
    moveTop() { this.raises++; }
  }
  const { FocusTimerController } = require("./focus-timer-controller");
  const timer = new FocusTimerController({ now: () => new Date(now) });
  const display = new DesktopFocusDisplay({
    now: () => now, timer, getData: () => ({ tasks: [] }), getIcon: () => null,
    getElectron: () => ({ remote: { BrowserWindow } }), onError: assert.fail
  });
  timer.subscribe((snapshot, done) => {
    if (done) display.pomodoroFinished(done);
    display.update(snapshot);
  });
  await timer.start({ mode: "pomodoro" });
  await new Promise(setImmediate);
  return {
    display, win: display.win, timer,
    async advance(ms) {
      now += ms;
      await timer.tick();
      display.update(timer.snapshot());
    },
    async click(kind) {
      await display.handleAction({ kind, phase: display.round?.phase, sessionId: display.sessionId });
      display.update(timer.snapshot());
    }
  };
}

test("Windows raises the same window once at each phase change including rest and the next round", async () => {
  const { display, win, timer, advance, click } = await windowsClock();
  assert.equal(win.raises, 1);
  await timer.pause();
  await timer.resume();
  assert.equal(win.raises, 3);
  await advance(1500000);
  assert.equal(win.raises, 4);
  win.top = false;
  await click("rest");
  assert.equal(win.top, true);
  assert.equal(win.raises, 5);
  await advance(600000);
  assert.equal(win.raises, 6);
  await click("next");
  assert.equal(win.raises, 7);
  assert.equal(display.win, win);
  assert.equal(win.repairs, 1);
  display.close();
});

test("Windows repairs lost topmost events immediately and ignores closed windows", async () => {
  const { display, win, advance, click } = await windowsClock();
  win.top = false;
  win.emit("always-on-top-changed", {}, false);
  assert.equal(win.top, true);
  assert.equal(win.repairs, 1);
  assert.equal(win.raises, 2);
  await click("close");
  win.top = false;
  win.emit("always-on-top-changed", {}, false);
  await advance(6000);
  assert.equal(display.win, null);
  assert.equal(win.repairs, 1);
  display.close();
});

test("Windows checks silent topmost loss every five seconds even when paused or resting", async () => {
  const { display, win, timer, advance, click } = await windowsClock();
  await timer.pause();
  const checks = win.checks, raises = win.raises;
  win.top = false;
  await advance(4999);
  assert.equal(win.checks, checks);
  await advance(1);
  assert.equal(win.top, true);
  await advance(5000);
  assert.equal(win.checks, checks + 2);
  assert.equal(win.raises, raises + 1);
  await timer.resume();
  await advance(1500000);
  await click("rest");
  win.top = false;
  await advance(5000);
  assert.equal(win.top, true);
  assert.equal(win.repairs, 2);
  assert.equal(display.round.phase, "break");
  display.close();
});

test("Windows leaves hidden windows alone and recovers without stealing focus after a native error", async t => {
  const { display, win, advance } = await windowsClock();
  const warn = t.mock.method(console, "warn", () => {});
  win.focus = t.mock.fn();
  win.visible = false;
  win.top = false;
  await advance(5000);
  assert.equal(win.repairs, 0);
  assert.equal(win.raises, 1);
  win.visible = true;
  const repair = win.setAlwaysOnTop;
  win.setAlwaysOnTop = () => { throw new Error("window unavailable"); };
  await advance(5000);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(display.win, win);
  win.setAlwaysOnTop = repair;
  await advance(5000);
  assert.equal(win.top, true);
  assert.equal(win.focus.mock.callCount(), 0);
  display.close();
});

test("unavailable host reports once per session without failing the clock", () => {
  const errors = [];
  const display = new MacFocusMenu({
    getElectron: () => ({}), onError: (error) => errors.push(error)
  });
  display.update(reading("25:00"));
  display.update(reading("24:59"));
  assert.equal(errors.length, 1);
  display.update({ activeFocus: null });
  display.update(reading("00:01", "next"));
  assert.equal(errors.length, 2);
});

test("completed Windows rounds count waiting time, wait for an explicit start after skipping or finishing a ten-minute break", async () => {
  const { FocusTimerController } = require("./focus-timer-controller");
  const start = Date.UTC(2026, 11, 8, 10);
  let now = start, id = 0, state;
  const records = [];
  const timer = new FocusTimerController({
    now: () => new Date(now), createId: () => String(++id),
    recordSession: async session => records.push(session)
  });
  const task = { id: "future", title: "下一次访谈" };
  const display = new DesktopFocusDisplay({
    now: () => now, timer, getData: () => ({ tasks: [task] }), onError: assert.fail
  });
  display.openWindow = () => {
    display.win = { isDestroyed: () => false, destroy() {}, webContents: {
      executeJavaScript: async script => runInNewContext(script, { document: {}, window: { askFocusCredit: () => true, paintFocus: next => { state = next; } } })
    } };
    display.ready = true;
  };
  timer.subscribe((snapshot, done) => {
    if (done) display.pomodoroFinished(done);
    display.update(snapshot);
  });
  const click = (kind, fields) => display.handleAction({ kind, sessionId: state.sessionId, phase: state.phase, revision: state.revision, ...fields });
  await timer.start({ mode: "pomodoro" });
  await click("bind", { taskId: task.id });
  assert.equal(timer.snapshot().activeFocus.startedAt, new Date(start).toISOString());
  now += 1530000;
  await timer.tick();
  assert.equal(state.phase, "finished");
  assert.equal(state.wait, "+00:30");
  assert.equal(records[0].actualMinutes, 25);
  assert.equal(records[0].taskId, task.id);
  await click("next"); // A stale start cannot bypass the completed-round controls.
  assert.equal(timer.snapshot().activeFocus, null);
  await click("skip");
  display.update(timer.snapshot());
  assert.equal(state.phase, "ready");
  assert.equal(state.binding, task.title);
  assert.equal(timer.snapshot().activeFocus, null);
  const moved = display.win;
  await click("next");
  assert.equal(display.win, moved);
  assert.equal(state.phase, "running");
  assert.equal(state.time, "25:00");
  assert.equal(timer.snapshot().taskId, task.id);
  now += 1500000;
  await timer.tick();
  await click("rest");
  display.update(timer.snapshot());
  assert.equal(state.time, "10:00");
  now += 300000;
  await click("close");
  display.update(timer.snapshot());
  assert.equal(display.win, null);
  display.reopen();
  display.update(timer.snapshot());
  assert.equal(state.time, "05:00");
  assert.equal(state.progress, 0.5);
  await click("skip");
  display.update(timer.snapshot());
  assert.equal(state.phase, "ready");
  await click("bind", { taskId: "" });
  now += 10000;
  display.update(timer.snapshot());
  assert.equal(state.binding, "专注");
  assert.equal(state.time, "25:00");
  assert.equal(timer.snapshot().activeFocus, null);
  assert.equal(records.length, 2);
  await click("next");
  assert.equal(timer.snapshot().taskId, null);
  now += 1500000;
  await timer.tick();
  await click("rest");
  now += 599000;
  display.update(timer.snapshot());
  assert.equal(state.time, "00:01");
  now += 8000;
  display.update(timer.snapshot());
  assert.equal(state.phase, "ready");
  assert.equal(timer.snapshot().activeFocus, null);
  assert.equal(records.length, 3);
  const rested = display.win;
  await click("next");
  assert.equal(display.win, rested);
  assert.equal(state.phase, "running");
  assert.equal(records.length, 3);
  await timer.end(false);
  assert.equal(display.win, null);
});

test("Mac panel fits under the tray on offset and short displays, including a newly mounted tray", () => {
  const area = { x: -1024, y: 24, width: 1024, height: 800 };
  const menu = new MacFocusMenu({});
  menu.remote = { screen: {
    getDisplayNearestPoint: () => ({ workArea: area }),
    getCursorScreenPoint: () => ({ x: -50, y: 600 })
  } };
  assert.deepEqual(menu.panelBounds({ x: -955, y: 0, width: 50, height: 24 }),
    { x: -1024, y: 24, width: 312, height: 554 });
  area.height = 480;
  assert.deepEqual(menu.panelBounds({ x: 0, y: 0, width: 0, height: 0 }),
    { x: -312, y: 24, width: 312, height: 480 });
});

test("picker restores the compact position unless the user moved it while expanded", () => {
  const display = new DesktopFocusDisplay({});
  const workArea = { x: 0, y: 0, width: 1200, height: 800 };
  display.remote = { screen: { getDisplayMatching: () => ({ workArea }) } };
  let bounds = { x: 980, y: 700, width: 200, height: 74 };
  display.win = { getBounds: () => ({ ...bounds }), setBounds: next => { bounds = next; } };
  display.resize(true);
  display.resize(false);
  assert.deepEqual(bounds, { x: 980, y: 700, width: 200, height: 74 });
  display.resize(true);
  bounds.x = 50;
  bounds.y = 90;
  display.resize(false);
  assert.deepEqual(bounds, { x: 50, y: 90, width: 200, height: 74 });
});

test("Windows break label, time and ring share the sampled rest color", () => {
  const html = require("./windows-focus-panel").windowsPanelHtml(() => null);
  assert.match(html, /\.resting\{--rest:#0cce9b\}/);
  assert.match(html, /\.resting #ring\{--blue:var\(--rest\)\}/);
  assert.match(html, /\.resting #time,\.resting #label\{color:var\(--rest\)\}/);
});

test("Windows ignores stale topmost notifications and prevents repair feedback during a break", async () => {
  const { display, win, advance, click } = await windowsClock();
  await advance(1500000);
  await click("rest");
  const raised = win.raises;
  for (let i = 0; i < 20; i++) win.emit("always-on-top-changed", {}, false);
  assert.equal(win.raises, raised);
  win.top = false;
  const repair = win.setAlwaysOnTop;
  win.setAlwaysOnTop = function(value) {
    this.emit("always-on-top-changed", {}, false);
    repair.call(this, value);
  };
  win.emit("always-on-top-changed", {}, false);
  assert.equal(win.repairs, 1);
  assert.equal(win.raises, raised + 1);
  display.close();
});

test("Windows break refreshes once per displayed second, even when the host queues extra ticks", async () => {
  const { display, win, advance, click } = await windowsClock();
  const frames = [];
  win.webContents.executeJavaScript = async script => runInNewContext(script, { window: { paintFocus: frame => frames.push(frame) } });
  await advance(1500000);
  await click("rest");
  for (let i = 0; i < 8; i++) await advance(125);
  assert.deepEqual(frames.map(frame => frame.time), ["25:00", "10:00", "09:59"]);
  assert.equal(display.win, win);
  display.close();
});
