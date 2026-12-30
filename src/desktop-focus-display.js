const { formatLocalDate } = require("./core");
const { formatSeconds } = require("./focus-timer-controller");
const { windowsPanelHtml } = require("./windows-focus-panel");

const COMPACT = { width: 200, height: 74 };
const PICKER = { width: 312, height: 360 };
const BREAK_MS = 10 * 60 * 1000;
const TOP_CHECK_MS = 5000;

class DesktopFocusDisplay {
  constructor({ getElectron, getIcon, getData, timer, onError, now = Date.now }) {
    Object.assign(this, { getElectron, getIcon, getData, timer, onError, now });
    this.sessionId = null;
    this.win = null;
    this.round = null;
    this.expanded = false;
    this.ready = false;
    this.lastState = "";
  }

  pomodoroFinished(focus) {
    if (focus.mode !== "pomodoro" || focus.sessionId !== this.sessionId) return;
    this.round = {
      focus, taskId: focus.taskId, phase: "finished",
      finishedAt: Date.parse(focus.startedAt) + (focus.plannedSeconds + focus.pausedSeconds) * 1000
    };
  }

  update(snapshot) {
    const id = snapshot.activeFocus?.sessionId;
    try {
      if (id && id !== this.sessionId) {
        this.round = null;
        this.sessionId = id;
        if (this.win && this.ready) {
          this.lastPhase = null;
          this.resize(false);
        } else {
          this.disposeSurface();
          this.openWindow();
        }
      } else if (!id && !this.round) {
        this.close();
        return;
      }
      this.snapshot = snapshot;
      if (this.round && this.round.phase !== "ready" && this.expanded) this.resize(false);
      if (this.ready) {
        const win = this.win;
        this.paint().catch(error => this.fail(error, win));
      }
    } catch (error) {
      this.fail(error, this.win);
    }
  }

  reopen() {
    if (this.win || !this.sessionId || (!this.round && !this.timer.snapshot().activeFocus)) return;
    try {
      this.snapshot = this.timer.snapshot();
      this.openWindow();
    } catch (error) {
      this.fail(error, this.win);
    }
  }

  openWindow() {
    this.remote = this.getElectron().remote;
    const win = new this.remote.BrowserWindow({
      ...COMPACT, title: "DailyFlow 专注", useContentSize: true, frame: false,
      alwaysOnTop: true, show: false, skipTaskbar: true, transparent: true,
      resizable: false, maximizable: false, minimizable: false,
      webPreferences: { backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false }
    });
    this.win = win;
    win.removeMenu();
    win.on("always-on-top-changed", (_event, onTop) => {
      // A delayed notification can arrive after Windows has already restored the window.
      if (onTop === false) this.checkOnTop(win, false);
    });
    win.once("closed", () => {
      if (this.win === win) this.disposeSurface();
    });
    const html = windowsPanelHtml(this.getIcon);
    win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html)).then(async () => {
      if (this.win !== win) return;
      this.ready = true;
      await this.paint();
      if (this.win !== win) return;
      win.showInactive();
      this.checkOnTop(win, true);
      await this.listen(win);
    }).catch(error => this.fail(error, win));
  }

  checkOnTop(win, raise) {
    if (this.win !== win || !this.ready || this.checkingTop) return;
    this.checkingTop = true;
    const now = this.now();
    try {
      if (win.isDestroyed() || win.isVisible?.() === false) return;
      const lost = win.isAlwaysOnTop?.() === false;
      if (!raise && lost && now < this.retryTopAfter) {
        this.nextTopCheck = this.retryTopAfter;
        return;
      }
      if (raise || now >= this.nextTopCheck || this.nextTopCheck == null || lost) this.nextTopCheck = now + TOP_CHECK_MS;
      if (lost) {
        this.retryTopAfter = now + 1000;
        win.setAlwaysOnTop(true);
      }
      if (raise || lost) win.moveTop?.();
    } catch (error) {
      // A native window error must not close the timer or end the break.
      console.warn("DailyFlow Windows focus window stacking", error);
    } finally {
      this.checkingTop = false;
    }
  }

  resize(expand) {
    if (expand === this.expanded) return;
    const bounds = this.win.getBounds();
    const area = this.remote.screen.getDisplayMatching(bounds).workArea;
    const restore = !expand && bounds.x === this.pickerBounds.x && bounds.y === this.pickerBounds.y;
    const anchor = restore ? this.compactBounds : bounds;
    if (expand) this.compactBounds = bounds;
    const size = expand ? PICKER : COMPACT;
    const width = Math.min(size.width, area.width);
    const height = Math.min(size.height, area.height);
    const x = Math.max(area.x, Math.min(anchor.x, area.x + area.width - width));
    const y = Math.max(area.y, Math.min(anchor.y, area.y + area.height - height));
    this.win.setBounds({ x, y, width, height });
    if (expand) this.pickerBounds = this.win.getBounds();
    this.expanded = expand;
  }

  async paint() {
    const { activeFocus, displaySeconds, formattedDisplay } = this.snapshot;
    const round = this.round;
    const now = this.now();
    if (round?.phase === "break" && now >= round.breakEnd) round.phase = "ready";
    const state = {
      phase: round?.phase || activeFocus.status,
      sessionId: this.sessionId, revision: activeFocus?.revision,
      time: formattedDisplay, binding: activeFocus?.taskId ? activeFocus.taskTitle : "专注",
      progress: activeFocus?.mode === "pomodoro" ? 1 - displaySeconds / activeFocus.plannedSeconds : 0,
      expanded: this.expanded
    };
    if (round) {
      if (round.phase === "break") {
        const seconds = Math.ceil((round.breakEnd - now) / 1000);
        state.time = formatSeconds(seconds);
        state.progress = 1 - seconds * 1000 / BREAK_MS;
      } else if (round.phase === "finished") {
        state.time = formatSeconds(round.focus.plannedSeconds);
        state.wait = "+" + formatSeconds(Math.floor((now - round.finishedAt) / 1000));
      } else {
        state.binding = this.nextTask()?.title || "专注";
      }
    }
    // Check even when a paused or ready clock has no new text to paint.
    const changedPhase = this.lastPhase !== state.phase;
    this.lastPhase = state.phase;
    if (this.nextTopCheck != null && (changedPhase || now >= this.nextTopCheck)) {
      this.checkOnTop(this.win, changedPhase);
    }
    let taskData;
    if (this.expanded) {
      const data = this.getData();
      const today = formatLocalDate(new Date(now));
      if (this.sentTasks !== data.tasks || this.today !== today) {
        taskData = { today, tasks: data.tasks.filter(t => !t.completed).map(({ id, title, dueDate }) => ({ id, title, dueDate })) };
        this.sentTasks = data.tasks;
        this.today = today;
      }
    }
    const json = JSON.stringify(state);
    if (this.lastState === json && !taskData) return;
    this.lastState = json;
    const seq = this.paintSequence = (this.paintSequence || 0) + 1;
    await this.win.webContents.executeJavaScript('window.paintFocus(' + json + ',' + (JSON.stringify(taskData) || 'null') + ',' + seq + ')');
  }

  async listen(win) {
    while (this.win === win) {
      const action = await win.webContents.executeJavaScript("window.nextFocusAction()");
      if (this.win !== win) return;
      try {
        await this.handleAction(action);
      } catch (error) {
        console.warn("DailyFlow Windows focus action", error);
        if (this.win === win) await win.webContents.executeJavaScript("window.focusActionError()");
      }
      if (this.win === win) this.update(this.timer.snapshot());
    }
  }

  nextTask() {
    return this.getData().tasks.find(task => task.id === this.round.taskId && !task.completed);
  }

  async handleAction(action) {
    if (action.sessionId !== this.sessionId) return;
    if (action.kind === "close") { this.disposeSurface(); return; }
    const current = this.timer.snapshot().activeFocus;
    if (current) {
      if (current.sessionId !== action.sessionId || current.revision !== action.revision) return;
      if (action.kind === "picker") this.resize(true);
      if (action.kind === "back") this.resize(false);
      if (action.kind === "pause") await this.timer.pause(undefined, action);
      if (action.kind === "resume") await this.timer.resume(undefined, action);
      if (action.kind === "bind") {
        const task = this.getData().tasks.find(t => t.id === action.taskId && !t.completed);
        if (task || !action.taskId) await this.timer.bindTask(task, action, (title, duration) =>
          this.win.webContents.executeJavaScript(`window.askFocusCredit(document,${JSON.stringify(title)},${JSON.stringify(duration)},undefined,true)`));
        if (this.win) this.resize(false);
      }
      return;
    }
    const round = this.round;
    if (!round || round.phase !== action.phase) return;
    if (action.kind === "rest" && round.phase === "finished") {
      round.phase = "break";
      round.breakEnd = this.now() + BREAK_MS;
    }
    if (action.kind === "skip" && ["finished", "break"].includes(round.phase)) {
      round.phase = "ready";
      return;
    }
    if (round.phase !== "ready") return;
    if (action.kind === "picker") this.resize(true);
    if (action.kind === "back") this.resize(false);
    if (action.kind === "bind") {
      if (action.taskId && !this.getData().tasks.some(task => task.id === action.taskId && !task.completed)) return;
      round.taskId = action.taskId || null;
      this.resize(false);
    }
    if (action.kind === "next") {
      const task = this.nextTask();
      await this.timer.start({ mode: "pomodoro", taskId: task?.id, taskTitle: task?.title });
    }
  }

  fail(error, win) {
    if (this.win !== win) return;
    this.disposeSurface();
    this.onError(error);
  }

  disposeSurface() {
    const win = this.win;
    this.win = null;
    this.ready = this.expanded = false;
    this.nextTopCheck = this.retryTopAfter = null;
    this.sentTasks = null;
    this.lastState = "";
    if (win && !win.isDestroyed()) win.destroy();
  }

  close() {
    this.round = null;
    this.disposeSurface();
    this.sessionId = null;
  }
}

module.exports = { DesktopFocusDisplay };
