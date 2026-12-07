// Only the plugin's focus controller owns the clock. The native surfaces show its latest reading.
const WINDOW_HTML = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; height: 100vh; display: grid; place-items: center; font: 600 32px "Segoe UI", sans-serif; }
  output { font-variant-numeric: tabular-nums; }
</style></head><body><output aria-label="专注时间"></output></body></html>`;
const WINDOW_URL = "data:text/html;charset=utf-8," + encodeURIComponent(WINDOW_HTML);

class DesktopFocusDisplay {
  constructor({ isMac, getElectron, onError }) {
    this.isMac = isMac;
    this.getElectron = getElectron;
    this.onError = onError;
    this.sessionId = null;
    this.tray = null;
    this.win = null;
    this.windowReady = false;
    this.text = "";
  }

  update(snapshot) {
    const sessionId = snapshot.activeFocus?.sessionId || null;
    const newSession = sessionId !== this.sessionId;
    if (newSession) this.close();
    if (!sessionId) return;

    this.sessionId = sessionId;
    const text = snapshot.formattedDisplay;
    if (!newSession && text === this.text) return;
    this.text = text;
    try {
      if (newSession) {
        const electron = this.getElectron();
        if (this.isMac) {
          this.tray = new electron.remote.Tray(electron.nativeImage.createEmpty());
        } else {
          this.openWindow(electron.remote, snapshot.taskTitle);
        }
      }
      if (this.tray) this.tray.setTitle("🍅 " + text, { fontType: "monospacedDigit" });
      if (this.windowReady) this.writeWindowTime();
    } catch (error) {
      this.fail(error);
    }
  }

  openWindow(remote, taskTitle) {
    const win = new remote.BrowserWindow({
      title: taskTitle,
      width: 220, height: 68, useContentSize: true,
      alwaysOnTop: true, show: false, skipTaskbar: true,
      resizable: false, maximizable: false, minimizable: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    this.win = win;
    win.removeMenu();
    win.once("closed", () => {
      if (this.win !== win) return;
      // Keep the session id so the next tick does not reopen a dismissed window.
      this.win = null;
      this.windowReady = false;
    });
    win.loadURL(WINDOW_URL).then(async () => {
      if (this.win !== win) return;
      win.setTitle(taskTitle);
      this.windowReady = true;
      await this.writeWindowTime();
      if (this.win === win) win.showInactive();
    }).catch((error) => {
      if (this.win === win) this.fail(error);
    });
  }

  writeWindowTime() {
    const win = this.win;
    return win.webContents.executeJavaScript(
      'document.querySelector("output").textContent = ' + JSON.stringify(this.text)
    ).catch((error) => {
      if (this.win === win) this.fail(error);
    });
  }

  fail(error) {
    // Preserve the session id on failure to avoid retrying and notifying on every tick.
    this.disposeSurface();
    this.onError(error);
  }

  disposeSurface() {
    const win = this.win;
    this.win = null;
    this.windowReady = false;
    if (win && !win.isDestroyed()) win.destroy();
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
    this.tray = null;
  }

  close() {
    this.disposeSurface();
    this.sessionId = null;
    this.text = "";
  }
}

module.exports = { DesktopFocusDisplay };
