const tomatoIcon = require("./focus-tomato");
const { formatLocalDate } = require("./core");
const { panelHtml } = require("./mac-focus-panel");

class MacFocusMenu {
  constructor({ timer, getElectron, getData, onError }) {
    Object.assign(this, { timer, getElectron, getData, onError });
    this.sessionId = null;
    this.tray = null;
    this.panel = null;
    this.ready = false;
    this.lastTitle = "";
    this.lastState = "";
    this.sentData = null;
  }

  update(snapshot) {
    const id = snapshot.activeFocus?.sessionId || null;
    const started = id && id !== this.sessionId;
    this.sessionId = id;
    try {
      if (started && !this.tray) {
        const electron = this.getElectron();
        this.remote = electron.remote;
        const icon = this.remote.nativeImage.createFromDataURL(tomatoIcon).resize({ height: 18 });
        this.tray = new this.remote.Tray(icon);
        this.tray.on("click", () => this.togglePanel().catch(error => this.onError(error)));
      }
      if (!this.tray) return;
      const title = id ? snapshot.formattedDisplay : "";
      if (title !== this.lastTitle) {
        this.tray.setTitle(title, { fontType: "monospacedDigit" });
        this.lastTitle = title;
      }
      if (this.ready && this.panel.isVisible()) {
        this.paint(snapshot).catch(error => { if (this.panel) this.onError(error); });
      }
    } catch (error) {
      this.close();
      this.onError(error);
    }
  }

  async paint(snapshot) {
    const view = this.panel.webContents;
    const data = this.getData();
    const today = formatLocalDate(new Date());
    let taskData;
    if (this.sentData !== data || this.today !== today) {
      const tasks = data.tasks.filter(task => !task.completed)
        .map(({ id, title, dueDate }) => ({ id, title, dueDate }));
      const recent = [...new Set(data.focusSessions.slice().reverse().flatMap(s => [s.taskId, ...(s.allocations || []).slice().reverse().map(part => part.taskId)]).filter(Boolean))];
      taskData = { tasks, recent, today };
      this.sentData = data;
      this.today = today;
    }
    const state = JSON.stringify(snapshot);
    if (!taskData && this.lastState === state) return;
    this.lastState = state;
    await view.executeJavaScript('window.paintFocus(' + state + ',' + (JSON.stringify(taskData) || 'null') + ')');
  }

  async togglePanel() {
    if (!this.tray) return;
    if (this.panel && (!this.ready || this.panel.isVisible())) {
      this.destroyPanel();
      return;
    }
    const anchor = this.tray.getBounds();
    const area = this.remote.screen.getDisplayMatching(anchor).workArea;
    const width = Math.min(324, area.width);
    const y = Math.max(area.y, anchor.y + anchor.height);
    const win = new this.remote.BrowserWindow({
      x: Math.round(Math.max(area.x, Math.min(anchor.x + (anchor.width - width) / 2, area.x + area.width - width))),
      y, width, height: Math.min(486, area.y + area.height - y),
      frame: false, resizable: false, show: false, alwaysOnTop: true, skipTaskbar: true,
      title: "DailyFlow 专注", webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true }
    });
    this.panel = win;
    win.on("blur", () => {
      if (this.panel !== win || !this.tray) return;
      const point = this.remote.screen.getCursorScreenPoint();
      const b = this.tray.getBounds();
      if (point.x >= b.x && point.x < b.x + b.width && point.y >= b.y && point.y < b.y + b.height) return;
      this.destroyPanel();
    });
    win.once("closed", () => { if (this.panel === win) this.destroyPanel(); });
    try {
      await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(panelHtml));
      if (this.panel !== win) return;
      await this.paint(this.timer.snapshot());
      if (this.panel !== win) return;
      this.ready = true;
      win.show();
      this.update(this.timer.snapshot());
      await this.listen(win);
    } catch (error) {
      if (this.panel === win) {
        this.destroyPanel();
        this.onError(error);
      }
    }
  }

  async listen(win) {
    while (this.panel === win) {
      // A sandboxed page hands back one user gesture at a time through this promise.
      const action = await win.webContents.executeJavaScript("window.nextFocusAction()");
      if (this.panel !== win) return;
      if (action.kind === "exit") { this.close(); return; }
      if (action.kind === "dismiss") { this.destroyPanel(); return; }
      const current = this.timer.snapshot();
      try {
        if (action.kind === "start" && !current.activeFocus) {
          const task = this.getData().tasks.find(t => t.id === action.taskId && !t.completed);
          if (!action.taskId || task) {
            await this.timer.start({ mode: action.mode, taskId: task?.id, taskTitle: task?.title });
          }
        } else if (current.activeFocus && current.activeFocus.sessionId === action.sessionId &&
            current.activeFocus.revision === action.revision) {
          if (action.kind === "bind") {
            const task = this.getData().tasks.find(t => t.id === action.taskId && !t.completed);
            if (task || !action.taskId) await this.timer.bindTask(task, action, (title, duration) =>
              win.webContents.executeJavaScript(`window.askFocusCredit(document,${JSON.stringify(title)},${JSON.stringify(duration)})`));
          }
          if (action.kind === "pause" && current.isRunning) await this.timer.pause();
          if (action.kind === "resume" && current.isPaused) await this.timer.resume();
          if (action.kind === "end" && current.isPaused) await this.timer.end(false);
        }
      } catch (error) {
        console.warn("DailyFlow menu action", error);
        if (this.panel === win) await win.webContents.executeJavaScript('window.focusActionError()');
      }
      if (this.panel === win) await this.paint(this.timer.snapshot());
    }
  }

  destroyPanel() {
    const win = this.panel;
    this.panel = null;
    this.ready = false;
    this.sentData = null;
    this.lastState = "";
    if (win && !win.isDestroyed()) win.destroy();
  }

  close() {
    this.destroyPanel();
    if (this.tray && !this.tray.isDestroyed()) this.tray.destroy();
    this.tray = null;
    this.lastTitle = "";
    // Keep sessionId so exiting the menu lasts until the next start.
  }
}

module.exports = { MacFocusMenu };
