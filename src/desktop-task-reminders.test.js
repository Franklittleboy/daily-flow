const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { DesktopTaskReminders } = require("./desktop-task-reminders");

function fixture() {
  const storage = new Map();
  const windows = [];
  const opened = [];
  const notices = [];
  const completed = [];
  const saveErrors = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.actions = [];
      this.scripts = [];
      this.webContents = { executeJavaScript: script => {
        this.scripts.push(script);
        if (script !== "window.nextReminderAction()") return;
        return this.actions.length ? this.actions.shift() : new Promise(resolve => { this.waiting = resolve; });
      } };
      windows.push(this);
    }
    removeMenu() {}
    setVisibleOnAllWorkspaces(visible, options) { this.workspaces = { visible, ...options }; }
    async loadURL(url) { this.html = decodeURIComponent(url); }
    showInactive() { this.shown = true; }
    isDestroyed() { return Boolean(this.destroyed); }
    getBounds() { return this.options; }
    setSize(width, height) { Object.assign(this.options, { width, height }); }
    click(action) {
      if (!this.waiting) { this.actions.push(action); return; }
      const resolve = this.waiting;
      this.waiting = null;
      resolve(action);
    }
    destroy() { this.destroyed = true; this.click({ kind: "close" }); }
  }
  const screen = {
    getCursorScreenPoint: () => ({ x: 2000, y: 50 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 1600, y: 40, width: 1024, height: 728 } })
  };
  const options = {
    app: { loadLocalStorage: key => storage.get(key), saveLocalStorage: (key, value) => storage.set(key, value) },
    getElectron: () => ({ remote: { screen, BrowserWindow } }),
    openTask: id => opened.push(id),
    completeTask: async id => completed.push(id),
    fallback: task => notices.push(task.id),
    onError: () => {},
    onSaveError: error => saveErrors.push(error)
  };
  return { options, windows, opened, notices, completed, saveErrors, reminders: new DesktopTaskReminders(options) };
}

const task = {
  id: "task", title: "<今天的任务>", dueDate: "2026-12-13",
  schedule: { key: "time", start: "00:02", end: "", zone: "Asia/Shanghai" }
};
const start = Date.parse("2026-12-13T00:02:00+08:00");
const flush = () => new Promise(resolve => setImmediate(resolve));

test("Mac reminders use a compact panel over full-screen spaces without entering full screen", async t => {
  t.mock.property(process, "platform", "darwin");
  const { reminders, windows } = fixture();
  reminders.check([task], start - 300000);
  await flush();
  const [win] = windows;
  assert.equal(win.options.type, "panel");
  assert.equal(win.options.fullscreen, false);
  assert.equal(win.options.fullscreenable, false);
  assert.equal(win.options.width, 356);
  assert.equal(win.options.height, 111);
  assert.equal(win.workspaces.visible, true);
  assert.equal(win.workspaces.visibleOnFullScreen, true);
  assert.equal(win.shown, true);
  reminders.close();
});

test("Windows reminders keep their regular always-on-top window", async t => {
  t.mock.property(process, "platform", "win32");
  const { reminders, windows } = fixture();
  reminders.check([task], start - 300000);
  await flush();
  const [win] = windows;
  assert.equal(win.options.type, undefined);
  assert.equal(win.workspaces, undefined);
  assert.equal(win.options.alwaysOnTop, true);
  assert.equal(win.shown, true);
  reminders.close();
});

test("desktop reminder starts five minutes early across midnight, opens the task, and survives restart without duplicates", async () => {
  const { reminders, windows, options, opened } = fixture();
  reminders.check([task], start - 300001);
  assert.equal(windows.length, 0);
  reminders.check([task, { ...task, id: "done", completed: true }, { ...task, id: "note", kind: "note" }], start - 300000);
  await flush();
  assert.equal(windows.length, 1);
  assert.equal(windows[0].shown, true);
  assert.equal(windows[0].options.x, 2252);
  assert.equal(windows[0].options.y, 56);
  assert.equal(windows[0].options.webPreferences.nodeIntegration, false);
  assert.match(windows[0].html, /&lt;今天的任务&gt;/);
  assert.equal((windows[0].html.match(/type="checkbox"/g) || []).length, 1);
  windows[0].click({ kind: "open", taskId: "task" });
  await flush();
  assert.deepEqual(opened, ["task"]);
  assert.equal(windows[0].destroyed, undefined);
  reminders.check([task], start + 3600000);
  assert.equal(windows[0].destroyed, undefined);
  windows[0].click({ kind: "close" });
  await flush();
  assert.equal(windows[0].destroyed, true);
  const restarted = new DesktopTaskReminders(options);
  restarted.check([task], start - 270000);
  restarted.check([{ ...task, id: "missed" }], start);
  assert.equal(windows.length, 1);
});

test("checking a reminder immediately removes only that task and keeps the other checkbox usable", async () => {
  const { reminders, windows, completed } = fixture();
  const second = { ...task, id: "other", title: "另外一项" };
  reminders.check([task, second], start - 300000);
  await flush();
  assert.equal((windows[0].html.match(/type="checkbox"/g) || []).length, 2);
  windows[0].click({ kind: "complete", taskId: "task" });
  await flush();
  assert.equal(windows[0].destroyed, undefined);
  assert.deepEqual(completed, ["task"]);
  assert.deepEqual(reminders.visible.map(({ task }) => task.id), ["other"]);
  assert.ok(windows[0].scripts.includes('window.updateReminderRow("task", true)'));
  windows[0].click({ kind: "complete", taskId: "other" });
  await flush();
  assert.deepEqual(completed, ["task", "other"]);
  assert.equal(windows[0].destroyed, true);
});

test("a failed save leaves the reminder open, resets the checkbox, and can be retried", async () => {
  const { options, windows, saveErrors } = fixture();
  let attempts = 0;
  const reminders = new DesktopTaskReminders({
    ...options,
    completeTask: async () => { if (!attempts++) throw new Error("Save failed"); }
  });
  reminders.check([task], start - 300000);
  await flush();
  windows[0].click({ kind: "complete", taskId: "task" });
  await flush();
  assert.equal(saveErrors.length, 1);
  assert.equal(windows[0].destroyed, undefined);
  assert.ok(windows[0].scripts.includes('window.updateReminderRow("task", false)'));
  windows[0].click({ kind: "complete", taskId: "task" });
  await flush();
  assert.equal(windows[0].destroyed, true);
});

test("a task completed in Obsidian is removed from the open reminders", () => {
  const { reminders, windows } = fixture();
  reminders.check([task], start - 300000);
  reminders.check([{ ...task, completed: true }], start + 300000);
  assert.equal(windows[0].destroyed, true);
});

test("if the native window is unavailable, use an Obsidian notice once", () => {
  const { options, notices } = fixture();
  const reminders = new DesktopTaskReminders({ ...options, getElectron: () => ({}) });
  reminders.check([task], start - 300000);
  reminders.check([task], start - 299000);
  assert.deepEqual(notices, ["task"]);
});

test("remote completion removes only the matching desktop reminder and closes the last window", async () => {
  const { reminders, windows, completed } = fixture();
  const other = { ...task, id: "other", title: "保留这一条" };
  reminders.check([task, other], start - 300000);
  await flush();
  reminders.check([{ ...task, completed: true }, other], start - 290000);
  await flush();
  assert.equal(windows[0].destroyed, true);
  assert.deepEqual(reminders.visible.map(item => item.task.id), ["other"]);
  assert.equal(windows.at(-1).shown, true);
  reminders.check([{ ...task, completed: true }, { ...other, completed: true }], start - 280000);
  assert.equal(windows.at(-1).destroyed, true);
  assert.equal(reminders.win, null);
  assert.deepEqual(completed, []);
});
