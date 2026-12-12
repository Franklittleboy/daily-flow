const MINUTE = 60000;
const LEAD_MINUTES = 5;
const VISIBLE_MS = 30000;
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
  return text.replace(/[&<>]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]);
}

function reminderHtml(reminders) {
  const buttons = reminders.map(({ task }, index) => {
    const time = task.schedule.start;
    return `<button class="task" data-index="${index}" title="打开待办"><time>${escapeText(time)}</time><span>${escapeText(task.title)}</span></button>`;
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
  .task { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 43px; padding: 7px 10px; background: #f2f5ff; color: inherit; border: 0; border-radius: 8px; text-align: left; font: inherit; cursor: pointer; }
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
<header>DailyFlow · 待办即将开始<button class="close" aria-label="关闭提醒">×</button></header>
<main>${buttons}</main>
<script>
  window.reminderAction = new Promise(resolve => {
    document.querySelector(".close").onclick = () => resolve(-1);
    document.querySelectorAll(".task").forEach(button => {
      button.onclick = () => resolve(Number(button.dataset.index));
    });
    document.addEventListener("keydown", event => { if (event.key === "Escape") resolve(-1); });
  });
</script></body></html>`;
}

class DesktopTaskReminders {
  constructor({ app, getElectron, openTask, fallback, onError }) {
    Object.assign(this, { app, getElectron, openTask, fallback, onError });
    this.shown = new Map(app.loadLocalStorage(STORAGE_KEY) || []);
    this.visible = [];
  }

  check(tasks, now = Date.now()) {
    const upcoming = upcomingReminders(tasks, now);
    const previous = new Set(this.visible.map(reminder => reminder.key));
    const stillVisible = now < this.hideAt ? upcoming.filter(reminder => previous.has(reminder.key)) : [];
    const fresh = upcoming.filter(reminder => !this.shown.has(reminder.key));
    if (!fresh.length && stillVisible.length === previous.size) return;
    if (fresh.length) {
      this.hideAt = now + VISIBLE_MS;
      for (const [key, timestamp] of this.shown) {
        if (timestamp < now - 24 * 60 * MINUTE) this.shown.delete(key);
      }
      for (const reminder of fresh) this.shown.set(reminder.key, reminder.timestamp);
      this.app.saveLocalStorage(STORAGE_KEY, [...this.shown]);
    }
    this.close();
    this.visible = [...stillVisible, ...fresh].sort((left, right) => left.timestamp - right.timestamp);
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
      win = new remote.BrowserWindow({
        x: workArea.x + Math.max(0, workArea.width - width - 16),
        y: workArea.y + Math.min(16, workArea.height - height),
        width, height, title: "DailyFlow 待办提醒", frame: false,
        resizable: false, maximizable: false, minimizable: false,
        alwaysOnTop: true, show: false, skipTaskbar: true,
        webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
      });
      this.win = win;
      win.removeMenu();
      if (process.platform === "darwin") {
        win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
      }
      win.once("closed", () => {
        if (this.win === win) { this.win = null; this.visible = []; }
      });
      await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(reminderHtml(reminders)));
      if (this.win !== win) return;
      win.showInactive();
      const choice = await win.webContents.executeJavaScript("window.reminderAction");
      if (this.win !== win) return;
      this.close();
      if (Number.isInteger(choice) && reminders[choice]) await this.openTask(reminders[choice].task.id);
    } catch (error) {
      if (win && this.win !== win) return;
      this.close();
      for (const { task } of fresh) this.fallback(task);
      this.onError(error);
    }
  }

  close() {
    const win = this.win;
    this.win = null;
    this.visible = [];
    if (win && !win.isDestroyed()) win.destroy();
  }
}

module.exports = { DesktopTaskReminders };
