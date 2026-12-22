const tomatoIcon = require("./focus-tomato");
const core = require("./core");
const { panelHtml } = require("./mac-focus-panel");

class MacFocusMenu {
  constructor({ timer, getElectron, getData, setData, openMain, openSettings, onError, getHoliday }) {
    this.getHoliday = getHoliday;
    Object.assign(this, { timer, getElectron, getData, setData, openMain, openSettings, onError });
    this.activePage = "focus";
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
        this.tray.on("click", (_event, bounds) => this.togglePanel(bounds).catch(error => this.onError(error)));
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
    const today = core.formatLocalDate(new Date());
    let taskData;
    if (this.sentData !== data || this.today !== today || !this.sentMonth) {
      const tasks = data.tasks.map(({ id, title, dueDate, completed, createdAt, listOrderAt }) =>
        ({ id, title, dueDate, completed, createdAt, listOrderAt }));
      const recent = [...new Set(data.focusSessions.slice().reverse().flatMap(s => [s.taskId, ...(s.allocations || []).slice().reverse().map(part => part.taskId)]).filter(Boolean))];
      const titles = new Map(tasks.map(task => [task.id, task.title]));
      const records = data.focusSessions.map(session => ({
        date: core.formatLocalDate(new Date(session.startedAt)),
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        minutes: session.actualMinutes,
        title: titles.get(session.taskId) || session.allocations?.find(p => p.taskId === session.taskId)?.taskTitle || "自由专注"
      })).reverse();
      const sessions = records.filter(record => record.date === today);
      const todayMinutes = sessions.reduce((sum, session) => sum + session.minutes, 0);
      const month = this.month || core.parseLocalDate(today);
      const weekStartsOn = data.settings.weekStartsOn;
      const cells = core.getMonthGrid(month.getFullYear(), month.getMonth(), weekStartsOn);
      while (cells.length < 42) {
        cells.push({ date: core.formatLocalDate(core.addDays(core.parseLocalDate(cells.at(-1).date), 1)), inMonth: false });
      }
      taskData = {
        tasks, recent, records, today, todayMinutes, todayCount: sessions.length,
        showCompleted: data.settings.showCompletedTasks,
        calendar: {
          label: `${month.getFullYear()}年${month.getMonth() + 1}月`,
          weekStartsOn,
          cells: cells.map(cell => {
            const { mark, festival, term } = this.getHoliday?.(cell.date) || {};
            return { ...cell, mark, festival, lunar: festival || term || core.formatLunarDay(cell.date) };
          })
        }
      };
      this.sentData = data;
      this.today = today;
      this.sentMonth = true;
    }
    const state = JSON.stringify(snapshot);
    if (!taskData && this.lastState === state) return;
    this.lastState = state;
    await view.executeJavaScript('window.paintFocus(' + state + ',' + (JSON.stringify(taskData) || 'null') + ')');
  }

  panelBounds(anchor = this.tray.getBounds()) {
    const screen = this.remote.screen;
    const point = anchor.width > 0 && anchor.height > 0
      ? { x: Math.round(anchor.x + anchor.width / 2), y: anchor.y + anchor.height }
      : screen.getCursorScreenPoint();
    const area = screen.getDisplayNearestPoint(point).workArea;
    const width = Math.min(312, area.width);
    const height = Math.min(554, area.height);
    const y = anchor.height > 0 && point.y >= area.y && point.y < area.y + 60
      ? Math.min(point.y, area.y + area.height - height) : area.y;
    return {
      x: Math.round(Math.max(area.x, Math.min(point.x - width / 2, area.x + area.width - width))),
      y, width, height
    };
  }

  async togglePanel(anchor) {
    if (!this.tray) return;
    if (this.panel && (!this.ready || this.panel.isVisible())) {
      this.destroyPanel();
      return;
    }
    const bounds = this.panelBounds(anchor);
    const win = new this.remote.BrowserWindow({
      ...bounds, type: "panel", fullscreenable: false, maximizable: false, minimizable: false,
      frame: false, resizable: false, show: false, alwaysOnTop: true, skipTaskbar: true,
      title: "DailyFlow 菜单栏", webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true }
    });
    this.panel = win;
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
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
      await win.webContents.executeJavaScript(`window.showDailyFlowPage(${JSON.stringify(this.activePage)})`);
      if (this.panel !== win) return;
      this.ready = true;
      win.setBounds(this.panelBounds(anchor));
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
      if (!action || typeof action.kind !== "string") continue;
      if (action.kind === "exit") { this.close(); return; }
      if (action.kind === "dismiss") { this.destroyPanel(); return; }
      try {
        if (await this.handleAgendaAction(action)) {
          if (this.panel === win) {
            await this.paint(this.timer.snapshot());
            await win.webContents.executeJavaScript(`window.focusActionDone(${JSON.stringify(action.kind)},${JSON.stringify(action.title || "")},${JSON.stringify(action.form || "")})`);
          }
          continue;
        }
        const current = this.timer.snapshot();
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
        else if (action.kind === "openSettings" || action.kind === "openMain") this.onError(error);
      }
      if (this.panel === win) await this.paint(this.timer.snapshot());
    }
  }

  async handleAgendaAction(action) {
    switch (action.kind) {
      case "page":
        if (["inbox", "calendar", "focus"].includes(action.page)) this.activePage = action.page;
        return true;
      case "month": {
        const today = core.parseLocalDate(this.today);
        const month = this.month || today;
        this.month = action.step === -1 || action.step === 1
          ? new Date(month.getFullYear(), month.getMonth() + action.step, 1)
          : today;
        this.sentMonth = false;
        return true;
      }
      case "addTask": {
        const due = core.parseLocalDate(action.dueDate);
        if (action.dueDate && (!due || core.formatLocalDate(due) !== action.dueDate)) {
          throw new Error("Invalid task date");
        }
        await this.setData(core.createTask(this.getData(), { title: action.title, dueDate: action.dueDate || null }));
        return true;
      }
      case "completeTask": {
        const data = this.getData();
        if (typeof action.completed === "boolean" && data.tasks.some(task => task.id === action.taskId)) {
          await this.setData(core.completeTask(data, action.taskId, action.completed));
        }
        return true;
      }
      case "openMain":
        this.destroyPanel();
        await this.openMain(typeof action.taskId === "string" ? action.taskId : null);
        return true;
      case "openSettings":
        this.destroyPanel();
        await this.openSettings();
        return true;
      default:
        return false;
    }
  }

  destroyPanel() {
    const win = this.panel;
    this.panel = null;
    this.ready = false;
    this.sentData = null;
    this.lastState = "";
    this.sentMonth = false;
    this.month = null;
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
