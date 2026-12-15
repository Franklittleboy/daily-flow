const MINUTE = 60000;
const LEAD_MINUTES = 5;
const STORAGE_KEY = "daily-flow-desktop-task-reminders";

function upcomingReminders(tasks, now) {
  const windows = new Map();
  const minute = Math.floor(now / MINUTE) * MINUTE;
  const upcoming = [];
  for (const task of tasks) {
    if (!task.schedule || !task.dueDate || task.completed || task.kind === "note") continue;
    const { start, zone, key } = task.schedule;
    if (!windows.has(zone)) {
      let formatter;
      try {
        formatter = new Intl.DateTimeFormat("en-CA", {
          timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", hourCycle: "h23"
        });
      } catch {
        windows.set(zone, new Map());
        continue;
      }
      const window = new Map();
      for (let offset = 1; offset <= LEAD_MINUTES; offset++) {
        const timestamp = minute + offset * MINUTE;
        const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
        const clock = parts.year + "-" + parts.month + "-" + parts.day + "T" + parts.hour + ":" + parts.minute;
        if (!window.has(clock)) window.set(clock, timestamp);
      }
      windows.set(zone, window);
    }
    const timestamp = windows.get(zone).get(task.dueDate + "T" + start);
    if (timestamp === undefined) continue;
    upcoming.push({ task, timestamp, key: JSON.stringify([task.id, key, task.dueDate, start, zone]) });
  }
  return upcoming.sort((left, right) => left.timestamp - right.timestamp);
}

function escapeText(text) {
  return text.replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);
}

function reminderHtml(reminders, completing) {
  const rows = reminders.map(({ task }) => {
    const time = task.schedule.start;
    const saving = completing.has(task.id) ? " checked disabled" : "";
    return `<div class="task" data-task-id="${escapeText(task.id)}">
      <input type="checkbox" aria-label="标记这条待办为已完成"${saving}>
      <button class="open" title="打开待办"><time>${escapeText(time)}</time><span>${escapeText(task.title)}</span></button>
    </div>`;
  }).join("");
  return `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>DailyFlow 待办提醒</title><style>
  :root { color-scheme: light dark; font: 14px system-ui, sans-serif; --accent: #365bcc; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 14px; color: #212537; background: #fff; }
  header { display: flex; gap: 8px; align-items: center; margin-bottom: 10px; font-weight: 650; }
  header::before { content: ''; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
  .close { margin-left: auto; border: 0; border-radius: 6px; background: transparent; color: inherit; font-size: 20px; line-height: 24px; width: 30px; cursor: pointer; }
  main { display: grid; gap: 6px; max-height: calc(100vh - 64px); overflow: auto; }
  .task { display: flex; align-items: center; gap: 8px; min-height: 43px; padding: 0 10px; background: #f2f5ff; border-radius: 8px; }
  .task input { flex: none; width: 16px; height: 16px; margin: 0; accent-color: var(--accent); cursor: pointer; }
  .open { display: flex; align-items: center; gap: 10px; flex: 1; min-width: 0; align-self: stretch; padding: 7px 0; background: none; border: 0; text-align: left; color: inherit; font: inherit; cursor: pointer; }
  .task span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  time { color: var(--accent); font-weight: 650; font-variant-numeric: tabular-nums; }
  .task:hover, .close:hover { background: #e4ebff; }
  button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  @media (prefers-color-scheme: dark) {
    :root { --accent: #9ab2ff; }
    body { background: #232631; color: #f4f5fa; }
    .task { background: #31384c; }
    .task:hover, .close:hover { background: #3a4562; }
  }
</style><body>
<header>DailyFlow · 待办提醒<button class="close" aria-label="关闭提醒">×</button></header>
<main>${rows}</main>
<script>
  const actions = [];
  let waiting;
  function send(action) {
    if (waiting) {
      waiting(action);
      waiting = null;
    } else actions.push(action);
  }
  window.nextReminderAction = () => actions.length ? actions.shift() : new Promise(resolve => { waiting = resolve; });
  document.querySelector(".close").onclick = () => send({ kind: "close" });
  document.querySelectorAll(".task").forEach(row => {
    const taskId = row.dataset.taskId;
    row.querySelector(".open").onclick = () => send({ kind: "open", taskId });
    const checkbox = row.querySelector("input");
    checkbox.onchange = () => {
      checkbox.disabled = true;
      send({ kind: "complete", taskId });
    };
  });
  window.updateReminderRow = (taskId, completed) => {
    const row = [...document.querySelectorAll(".task")].find(item => item.dataset.taskId === taskId);
    if (!row) return;
    if (completed) row.remove();
    else {
      const checkbox = row.querySelector("input");
      checkbox.checked = false;
      checkbox.disabled = false;
    }
  };
</script></body></html>`;
}

class DesktopTaskReminders {
  constructor({ app, getElectron, openTask, completeTask, fallback, onError, onSaveError }) {
    Object.assign(this, { app, getElectron, openTask, completeTask, fallback, onError, onSaveError });
    this.shown = new Map(app.loadLocalStorage(STORAGE_KEY) || []);
    this.visible = [];
    this.completing = new Set();
  }

  check(tasks, now = Date.now()) {
    const upcoming = upcomingReminders(tasks, now);
    const incomplete = new Set(tasks.filter(task => !task.completed).map(task => task.id));
    const stillVisible = this.visible.filter(({ task }) => incomplete.has(task.id) || this.completing.has(task.id));
    const fresh = upcoming.filter(reminder => !this.shown.has(reminder.key));
    if (!fresh.length && stillVisible.length === this.visible.length) return;
    if (fresh.length) {
      for (const [key, timestamp] of this.shown) {
        if (timestamp < now - 24 * 60 * MINUTE) this.shown.delete(key);
      }
      for (const reminder of fresh) this.shown.set(reminder.key, reminder.timestamp);
      this.app.saveLocalStorage(STORAGE_KEY, [...this.shown]);
    }
    const refreshed = new Set(fresh.map(({ task }) => task.id));
    this.render([...stillVisible.filter(({ task }) => !refreshed.has(task.id)), ...fresh], fresh);
  }

  render(reminders, fresh = []) {
    this.close();
    this.visible = reminders.sort((left, right) => left.timestamp - right.timestamp);
    if (this.visible.length) this.show(this.visible, fresh);
  }

  async show(reminders, fresh) {
    let win;
    try {
      const remote = this.getElectron().remote;
      const screen = remote.screen;
      const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
      const width = Math.min(356, workArea.width);
      const height = Math.min(264, 62 + reminders.length * 49, workArea.height);
      const isMac = process.platform === "darwin";
      win = new remote.BrowserWindow({
        ...(isMac ? { type: "panel", fullscreen: false, fullscreenable: false } : {}),
        x: workArea.x + Math.max(0, workArea.width - width - 16),
        y: workArea.y + Math.min(16, workArea.height - height),
        width, height, title: "DailyFlow 待办提醒", frame: false,
        resizable: false, maximizable: false, minimizable: false,
        alwaysOnTop: true, show: false, skipTaskbar: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
      });
      this.win = win;
      win.removeMenu();
      if (isMac) {
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      }
      win.once("closed", () => {
        if (this.win === win) { this.win = null; this.visible = []; }
      });
      await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(reminderHtml(reminders, this.completing)));
      if (this.win !== win) return;
      win.showInactive();
      while (this.win === win) {
        const action = await win.webContents.executeJavaScript("window.nextReminderAction()");
        if (this.win !== win) return;
        if (action.kind === "close") { this.close(); return; }
        if (!this.visible.some(({ task }) => task.id === action.taskId)) continue;
        if (action.kind === "open") {
          try { await this.openTask(action.taskId); }
          catch (error) { this.onError(error); }
        }
        if (action.kind === "complete") await this.complete(action.taskId);
      }
    } catch (error) {
      if (win && this.win !== win) return;
      this.close();
      for (const { task } of fresh) this.fallback(task);
      this.onError(error);
    }
  }

  async complete(taskId) {
    if (this.completing.has(taskId)) return;
    this.completing.add(taskId);
    try {
      await this.completeTask(taskId);
    } catch (error) {
      this.onSaveError(error);
      if (this.win) await this.win.webContents.executeJavaScript(`window.updateReminderRow(${JSON.stringify(taskId)}, false)`);
      return;
    } finally {
      this.completing.delete(taskId);
    }
    if (!this.visible.some(({ task }) => task.id === taskId)) return;
    this.visible = this.visible.filter(({ task }) => task.id !== taskId);
    if (!this.visible.length) { this.close(); return; }
    const win = this.win;
    await win.webContents.executeJavaScript(`window.updateReminderRow(${JSON.stringify(taskId)}, true)`);
    if (this.win !== win) return;
    const { width, height } = win.getBounds();
    win.setSize(width, Math.min(height, 62 + this.visible.length * 49));
  }

  close() {
    const win = this.win;
    this.win = null;
    this.visible = [];
    if (win && !win.isDestroyed()) win.destroy();
  }
}

module.exports = { DesktopTaskReminders };
