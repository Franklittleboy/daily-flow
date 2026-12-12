const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { DesktopTaskReminders } = require("./desktop-task-reminders");

function fixture() {
  const storage = new Map();
  const windows = [];
  const opened = [];
  const notices = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.action = new Promise(resolve => { this.click = resolve; });
      this.webContents = { executeJavaScript: () => this.action };
      windows.push(this);
    }
    removeMenu() {}
    setVisibleOnAllWorkspaces() {}
    async loadURL(url) { this.html = decodeURIComponent(url); }
    showInactive() { this.shown = true; }
    isDestroyed() { return Boolean(this.destroyed); }
    destroy() { this.destroyed = true; this.click(-1); }
  }
  const screen = {
    getCursorScreenPoint: () => ({ x: 2000, y: 50 }),
    getDisplayNearestPoint: () => ({ workArea: { x: 1600, y: 40, width: 1024, height: 728 } })
  };
  const options = {
    app: { loadLocalStorage: key => storage.get(key), saveLocalStorage: (key, value) => storage.set(key, value) },
    getElectron: () => ({ remote: { screen, BrowserWindow } }),
    openTask: id => opened.push(id),
    fallback: task => notices.push(task.id),
    onError: () => {}
  };
  return { options, windows, opened, notices, reminders: new DesktopTaskReminders(options) };
}

const task = {
  id: "task", title: "<今天的任务>", dueDate: "2026-12-13",
  schedule: { key: "time", start: "00:02", end: "", zone: "Asia/Shanghai" }
};
const start = Date.parse("2026-12-13T00:02:00+08:00");
const flush = () => new Promise(resolve => setImmediate(resolve));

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
  assert.equal((windows[0].html.match(/data-index="/g) || []).length, 1);
  windows[0].click(0);
  await flush();
  assert.deepEqual(opened, ["task"]);
  const restarted = new DesktopTaskReminders(options);
  restarted.check([task], start - 270000);
  restarted.check([{ ...task, id: "missed" }], start);
  assert.equal(windows.length, 1);
});

test("simultaneous tasks share a reminder, removed schedules leave it, and a new start can remind again", async () => {
  const { reminders, windows } = fixture();
  const second = { ...task, id: "other", title: "另外一项" };
  reminders.check([task, second], start - 300000);
  assert.equal((windows[0].html.match(/data-index="/g) || []).length, 2);
  const updated = { ...task, schedule: { ...task.schedule, start: "00:12" } };
  reminders.check([updated, { ...second, completed: true }], start - 299000);
  assert.equal(windows[0].destroyed, true);
  assert.equal(windows.length, 1);
  reminders.check([updated], start + 300000);
  await flush();
  assert.equal(windows.length, 2);
  assert.match(windows[1].html, /00:12/);
  reminders.check([updated], start + 330000);
  assert.equal(windows[1].destroyed, true);
  assert.equal(windows.length, 2);
});

test("if the native window is unavailable, use an Obsidian notice once", () => {
  const { options, notices } = fixture();
  const reminders = new DesktopTaskReminders({ ...options, getElectron: () => ({}) });
  reminders.check([task], start - 300000);
  reminders.check([task], start - 299000);
  assert.deepEqual(notices, ["task"]);
});
