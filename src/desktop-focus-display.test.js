const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const test = require("node:test");
const { DesktopFocusDisplay } = require("./desktop-focus-display");

function reading(text, sessionId = "session-1") {
  return { activeFocus: { sessionId }, formattedDisplay: text, taskTitle: "自由专注" };
}

test("menu bar follows the session, skips unchanged readings and is removed on idle or unload", () => {
  const titles = [];
  let destroyed = 0;
  class Tray {
    setTitle(text) { titles.push(text); }
    isDestroyed() { return false; }
    destroy() { destroyed++; }
  }
  const display = new DesktopFocusDisplay({
    isMac: true,
    getElectron: () => ({ remote: { Tray }, nativeImage: { createEmpty: () => ({}) } }),
    onError: assert.fail
  });
  display.update(reading("24:59"));
  display.update(reading("24:59"));
  display.update(reading("24:58"));
  display.update({ activeFocus: null });
  display.update(reading("00:01", "stopwatch"));
  display.close();
  assert.deepEqual(titles, ["🍅 24:59", "🍅 24:58", "🍅 00:01"]);
  assert.equal(destroyed, 2);
});

test("only the current window appears, and dismissing it lasts until the next session", async () => {
  const windows = [];
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.writes = [];
      this.webContents = { executeJavaScript: async (script) => this.writes.push(script) };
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
    isMac: false, getElectron: () => ({ remote: { BrowserWindow } }), onError: assert.fail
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
  assert.match(current.writes[0], /"00:02"$/);
  current.destroy();
  display.update(reading("00:03"));
  assert.equal(windows.length, 2);
  display.update(reading("25:00", "next"));
  assert.equal(windows.length, 3);
  display.close();
  assert.equal(windows[2].closed, true);
});

test("unavailable host reports once per session without failing the clock", () => {
  const errors = [];
  const display = new DesktopFocusDisplay({
    isMac: true, getElectron: () => ({}), onError: (error) => errors.push(error)
  });
  display.update(reading("25:00"));
  display.update(reading("24:59"));
  assert.equal(errors.length, 1);
  display.update({ activeFocus: null });
  display.update(reading("00:01", "next"));
  assert.equal(errors.length, 2);
});
