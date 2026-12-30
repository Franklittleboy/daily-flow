const { requestUrl, getIcon, ItemView, Menu, Modal, Notice, Platform, Plugin, PluginSettingTab, Setting } = require("obsidian");
const { history, historyKeymap, defaultKeymap, indentWithTab } = require("@codemirror/commands");
const { markdown } = require("@codemirror/lang-markdown");
const { Compartment, EditorState, RangeSetBuilder, StateEffect, StateField } = require("@codemirror/state");
const { Decoration, EditorView, ViewPlugin, WidgetType, keymap, placeholder } = require("@codemirror/view");
const core = require("./core");
const { HabitStore } = require("./habit-store");
const { timeField } = require("./time-picker");
const { renderHabits, renderHabitTasks, calendarHabits } = require("./habit-page");
const { reminders: habitReminders, today: habitToday } = require("./habits");
const { bindTaskDrag } = require("./task-drag");
const tomatoIcon = require("./focus-tomato");
const { renderFocusTrend } = require("./focus-trend");
const { scheduleAt, clock, focusByDate, timedEntries } = require("./calendar-layout");
const { Subscriptions, HOLIDAYS } = require("./ical-subscriptions");
const { GoogleCalendar, OutlookCalendar } = require("./google-calendar");
const { FeishuCalendar } = require("./feishu-calendar");
const { MobileFeishuCalendar, MobileOutlookCalendar } = require("./feishu-mobile");
const {
  FocusTimerController,
  formatSeconds
} = require("./focus-timer-controller");
const { askFocusCredit } = require("./focus-credit-dialog");
const { DesktopFocusDisplay } = require("./desktop-focus-display");
const { DesktopTaskReminders } = require("./desktop-task-reminders");

const { MacFocusMenu } = require("./mac-focus-menu");
const { VaultStore, MARKER, ATTACHMENTS, isRecord } = require("./vault-store");
const { writerId } = require("./monthly-records");
const { archiveDeletions } = require("./auto-archive");
const { parseYaml, stringifyYaml } = require("obsidian");

const NOTE_DRAFTS = "daily-flow-unsaved-notes";
const VIEW_TYPE_DAILY_FLOW = "daily-flow-view";
const IMAGE_ATTACHMENT_EXTENSIONS = new Set(["avif", "bmp", "gif", "heic", "heif", "jpeg", "jpg", "png", "webp"]);
const TASK_NAV_PANE_MIN_WIDTH = 240;
const TASK_NAV_PANE_MAX_WIDTH = 420;
const TASK_LIST_PANE_MIN_WIDTH = 360;
const TASK_LIST_PANE_MAX_WIDTH = 760;

class DailyFlowPlugin extends Plugin {
  onload() {
    this.stopped = false;
    this.pendingSave = Promise.resolve();
    this.ready = this.initialize().catch(error => {
      if (this.stopped) return;
      this.loadError = "DailyFlow 加载失败。" + error.message;
      new Notice(this.loadError, 10000);
    });
    this.registerView(VIEW_TYPE_DAILY_FLOW, (leaf) => new DailyFlowView(leaf, this));

    this.addRibbonIcon("calendar-check", "Open DailyFlow", () => {
      this.activateView();
    });

    this.addCommand({
      id: "open-daily-flow",
      name: "Open DailyFlow",
      callback: () => this.activateView()
    });
  }

  async initialize() {
    const config = await this.loadData();
    if (this.stopped) return;
    this.monthlyFocus = true;
    this.store = new VaultStore(this, { parseYaml, stringifyYaml });
    this.habits = new HabitStore(this.app.vault, () => {
      if (this.stopped) return;
      for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW)) view.refreshHabits?.();
    }, error => new Notice("习惯文件读取失败。" + error.message, 10000), () => writerId(this.app));
    this.app.workspace.onLayoutReady(() => {
      if (!this.stopped) this.watchDataFolder();
    });
    const data = await this.store.open(config);
    if (this.stopped) return;
    // Include changes received while the initial file scan was in progress.
    const changed = this.changedPaths;
    if (changed?.size) this.changedPaths = new Set();
    this.data = this.saved = changed?.size ? await this.store.read(data, changed) : data;
    if (this.stopped) return;
    if (this.changedPaths?.size) this.scheduleReload();
    this.noteDrafts = new Map();
    const drafts = this.app.loadLocalStorage(NOTE_DRAFTS);
    if (Array.isArray(drafts)) {
      for (const pair of drafts) {
        if (Array.isArray(pair) && typeof pair[0] === "string" && typeof pair[1]?.before === "string" &&
            typeof pair[1].note === "string") this.noteDrafts.set(pair[0], pair[1]);
      }
    }
    this.app.workspace.onLayoutReady(() => {
      if (!this.stopped && this.noteDrafts.size) this.recoverNotes().catch(error => new Notice(error.message));
    });
    if (this.registerDomEvent) {
      this.registerDomEvent(window, "pagehide", () => this.flushNote());
      this.registerDomEvent(document, "visibilitychange", () => { if (document.hidden) this.flushNote(); });
    }
    this.focusTimer = new FocusTimerController({
      activeFocus: this.data.activeFocus,
      defaultFocusMinutes: this.data.settings.defaultFocusMinutes,
      persistActiveFocus: async (activeFocus, session) => {
        const data = session ? core.createFocusSession(this.data, session) : this.data;
        if (session) data.focusSessions.at(-1).id = this.data.activeFocus.sessionId;
        await this.persist(core.normalizeData({ ...data, activeFocus }, this.data));
      }
    });
    if (Platform.isDesktopApp && (Platform.isMacOS || Platform.isWin)) {
      const options = {
        timer: this.focusTimer, getData: () => this.data,
        getElectron: () => window.electron || window.require("electron"),
        onError: (error) => {
          console.warn("DailyFlow desktop focus display", error);
          new Notice("桌面计时显示未能打开，专注仍在继续。请检查 Obsidian 桌面版本。");
        }
      };
      this.desktopFocus = Platform.isMacOS
        ? new MacFocusMenu({
          ...options,
          getHoliday: date => this.subscriptions?.label(date),
          setData: data => this.setDesktopTaskData(data),
          openMain: taskId => this.openDesktopTask(taskId),
          openSettings: async () => {
            await this.openDesktopTask();
            this.app.setting.open();
            this.app.setting.openTabById(this.manifest.id);
          }
        })
        : new DesktopFocusDisplay({ ...options, getIcon });
      if (Platform.isWin) {
        this.addCommand({
          id: "reopen-focus-window", name: "重新打开专注小窗",
          checkCallback: checking => {
            const display = this.desktopFocus;
            if (!display?.sessionId || display.win) return false;
            if (!checking) display.reopen();
            return true;
          }
        });
      }
      this.desktopReminders = new DesktopTaskReminders({
        app: this.app, getElectron: options.getElectron,
        openTask: taskId => this.openDesktopTask(taskId),
        completeTask: taskId => this.setDesktopTaskData(core.completeTask(this.data, taskId, true)),
        fallback: task => new Notice("待办即将开始 · " + task.schedule.start + " " + task.title, 10000),
        onError: error => console.warn("DailyFlow desktop task reminder", error),
        onSaveError: error => {
          console.warn("DailyFlow task completion", error);
          new Notice("未能保存待办的完成状态，请再试一次。");
        }
      });
      this.registerDomEvent(window, "unload", () => {
        this.desktopFocus?.close();
        this.desktopReminders?.close();
      });
    }
    this.focusTimer.subscribe((_snapshot, completedFocus) => {
      if (completedFocus) this.desktopFocus?.pomodoroFinished?.(completedFocus);
      this.refreshFocusViews({ pomodoroCompleted: Boolean(completedFocus) });
    });
    // Desktop Node timers keep the readout ticking when Chromium throttles hidden pages.
    const timers = this.desktopFocus && typeof window.require === "function" ? window.require("timers") : window;
    const tick = () => {
      this.focusTimer.tick(new Date()).catch(() => {});
      this.refreshFocusViews({ timerOnly: true });
    };
    this.app.workspace.onLayoutReady(() => {
      if (this.stopped) return;
      const interval = timers.setInterval(tick, 1000);
      this.register(() => timers.clearInterval(interval));
      tick();
      if (this.app.vault.getAbstractFileByPath) {
        const seen = new Map();
        let day = habitToday();
        let nextArchive = Date.now() + 15000;
        const maintain = async () => {
          if (this.stopped || Date.now() < nextArchive) return;
          const store = this.store;
          const idle = () => !this.stopped && this.store === store && this.data === this.saved &&
            !this.changedPaths?.size && !document.hidden &&
            !document.activeElement?.closest("input, textarea, [contenteditable=true]");
          if (!idle()) return;
          nextArchive = Infinity;
          try {
            await archiveDeletions(store, idle);
            nextArchive = Date.now() + (idle() ? 6 * 3600000 : 60000);
          } catch (error) {
            console.warn("DailyFlow 删除标记归集将在稍后重试", error);
            nextArchive = Date.now() + 3600000;
          }
        };
        const check = () => {
          if (this.stopped) return;
          maintain();
          if (day !== habitToday()) {
            day = habitToday();
            seen.clear();
            this.habits.refresh();
          }
          const names = habitReminders(this.habits.items, new Date(), seen, this.data.settings.weekStartsOn);
          if (names.length) new Notice("习惯打卡 · " + names.join("、"), 30000);
        };
        this.habits.open().then(check).catch(this.habits.report);
        const deferred = timers.setTimeout(maintain, 15000);
        this.register(() => timers.clearTimeout(deferred));
        const minute = timers.setInterval(check, 60000);
        this.register(() => timers.clearInterval(minute));
      }
    });
    this.desktopFocus?.update(this.focusTimer.snapshot());

    if (Platform.isDesktopApp && (Platform.isWin || Platform.isMacOS)) {
      const googleClient = typeof DAILYFLOW_GOOGLE_DESKTOP_CLIENT === "undefined" ? null : DAILYFLOW_GOOGLE_DESKTOP_CLIENT;
      this.calendars = [new GoogleCalendar(this, requestUrl, googleClient), new OutlookCalendar(this, requestUrl),
        new FeishuCalendar(this, requestUrl)];
    } else if (Platform.isMobile) {
      const showAuthorization = (calendar, url, code) => {
        const outlook = calendar instanceof OutlookCalendar;
        const modal = new Modal(this.app);
        modal.titleEl.setText(outlook ? "Outlook 设备授权" : "飞书设备授权");
        const content = modal.contentEl;
        content.addClass("daily-flow-mobile-feishu");
        content.createEl("p", { text: outlook
          ? "在微软网页输入下方代码，登录与电脑相同的 Microsoft 账号，完成后切回 Obsidian。授权加密保存在本机。"
          : "请用自己的飞书团队账号确认授权，再切回 Obsidian。等待期间不要关闭此窗口。" });
        if (code) {
          if (!outlook) content.createEl("p", { text: "如需验证码，请核对以下代码。请勿转发。" });
          content.createEl("code", { text: code });
          if (outlook) {
            const copy = content.createEl("button", { text: "复制代码" });
            copy.addEventListener("click", async () => {
              try { await navigator.clipboard.writeText(code); copy.setText("已复制"); }
              catch { new Notice("请长按上方代码手动复制。"); }
            });
          }
        }
        content.createEl("a", { text: outlook ? "前往微软授权" : "前往飞书授权", cls: "mod-cta", href: url,
          attr: { target: "_blank", rel: "noopener noreferrer" } });
        const login = calendar.login;
        modal.onClose = () => login.abort();
        modal.open();
        return () => { modal.onClose = () => {}; modal.close(); };
      };
      this.calendars = [MobileOutlookCalendar, MobileFeishuCalendar].map(Calendar => {
        const calendar = new Calendar(this, requestUrl, (url, code) => showAuthorization(calendar, url, code));
        return calendar;
      });
      this.registerDomEvent(document, "visibilitychange", () => {
        if (!document.hidden) this.syncCalendars(true);
      });
    }
    if (this.calendars) {
      this.registerInterval(window.setInterval(() => this.syncCalendars(true), 60000));
      this.syncCalendars();
    }
    const outlook = Platform.isDesktopApp && this.calendars?.find(calendar => calendar instanceof OutlookCalendar);
    if (outlook) {
      let lastCheck = 0;
      const checkCompletions = () => {
        if (!this.desktopReminders?.visible?.length && (document.hidden ||
            !this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW).some(leaf => leaf.view.containerEl.getClientRects().length))) return;
        lastCheck = Date.now();
        return outlook.reminders.pollCompletions();
      };
      this.registerInterval(window.setInterval(checkCompletions, 10000));
      this.registerDomEvent(window, "focus", () => {
        if (Date.now() - lastCheck >= 5000) checkCompletions();
      });
    }
    this.subscriptions = new Subscriptions(this.app, requestUrl, () => {
      for (const { view } of this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW)) {
        if (view.section === "calendar" && !view.activeTaskComposer && !view.activeTaskDetailId && !view.closeFloatingPopup) view.render();
      }
      if (this.desktopFocus && Platform.isMacOS) {
        this.desktopFocus.sentMonth = false;
        this.desktopFocus.update(this.focusTimer.snapshot());
      }
    });
    const refresh = () => this.subscriptions.updateDue();
    const interval = window.setInterval(refresh, 3600000);
    this.register(() => window.clearInterval(interval));
    refresh();
    this.addSettingTab(new DailyFlowSettingTab(this.app, this));
    if (this.desktopReminders) {
      const reminderInterval = timers.setInterval(() => this.desktopReminders.check(this.data.tasks), 5000);
      this.register(() => timers.clearInterval(reminderInterval));
      this.desktopReminders.check(this.data.tasks);
    }
  }

  onunload() {
    this.flushNote();
    this.stopped = true;
    if (this.habits?.timer) clearTimeout(this.habits.timer);
    this.subscriptions?.pending.clear();
    this.calendars?.forEach(calendar => calendar.close());
    this.desktopReminders?.close();
    this.desktopFocus?.close();
    this.desktopFocus = null;
    if (this.focusTimer) {
      this.focusTimer.destroy();
    }
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_DAILY_FLOW);
  }

  async activateView() {
    const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW);
    const leaf = leaves[0] || this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: VIEW_TYPE_DAILY_FLOW, active: true });
    this.app.workspace.revealLeaf(leaf);
    return leaf;
  }

  async openDesktopTask(taskId) {
    const leaf = await this.activateView();
    const win = leaf.view.containerEl.ownerDocument.defaultView;
    const browserWindow = (win.electron || win.require("electron")).remote.getCurrentWindow();
    if (browserWindow.isMinimized()) browserWindow.restore();
    browserWindow.show();
    browserWindow.focus();
    const task = this.data.tasks.find(item => item.id === taskId);
    if (task) {
      leaf.view.section = "tasks";
      leaf.view.taskFilter = "inbox";
      leaf.view.openTaskDetail(task);
    }
  }

  syncCalendars(force = false) {
    if (!this.calendars) return;
    // Only scheduled tasks can affect a remote event. Periodic and foreground
    // checks must still reconcile remote edits and retry interrupted writes.
    const tasks = this.data.tasks;
    if (!force && tasks === this.lastCalendarTasks) return;
    this.lastCalendarTasks = tasks;
    const scheduled = new Map();
    for (const task of tasks) {
      if (task.kind === "note" || !task.dueDate || !task.schedule) continue;
      scheduled.set(task.id, task);
    }
    const previous = this.scheduledTasks;
    this.scheduledTasks = scheduled;
    if (!force && previous?.size === scheduled.size && [...scheduled].every(([id, task]) => {
      const old = previous.get(id);
      return old === task || (old && task.title === old.title && task.completed === old.completed &&
        task.dueDate === old.dueDate && JSON.stringify(task.schedule) === JSON.stringify(old.schedule));
    })) return;
    this.calendars.forEach(calendar => calendar.sync());
  }

  showDataFolder(show) {
    document.body.classList.toggle("daily-flow-hide-data", !show);
  }

  watchDataFolder() {
    this.showDataFolder(this.app.loadLocalStorage("daily-flow-show-data") === true);
    this.changedPaths = new Set();
    const changed = path => {
      this.habits.watch(path);
      if (isRecord(path) || path.startsWith(ATTACHMENTS) || path === MARKER) {
        this.changedPaths.add(path);
        if (this.saved) this.scheduleReload();
      }
    };
    const vault = this.app.vault;
    for (const event of ["create", "modify", "delete"]) {
      this.registerEvent(vault.on(event, file => changed(file.path)));
    }
    this.registerEvent(vault.on("rename", (file, old) => {
      changed(old);
      changed(file.path);
    }));
    this.register(() => {
      clearTimeout(this.reloadTimer);
      this.showDataFolder(true);
    });
  }

  get deferTaskRefresh() {
    return !Platform.isDesktopApp && document.activeElement?.closest(".daily-flow-root :is(input, textarea, [contenteditable=true])");
  }

  editingChangedContent(data) {
    // Accept completion-only changes without replacing a field being edited
    // with a different version of that same field from another device.
    const active = document.activeElement;
    if (!Platform.isDesktopApp || !active?.closest(".daily-flow-root :is(input, textarea, [contenteditable=true])")) return false;
    const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW).find(item => item.view.containerEl.contains(active));
    const id = leaf?.view.activeTaskDetailId;
    if (!id) return false;
    const before = this.data.tasks.find(task => task.id === id);
    const after = data.tasks.find(task => task.id === id);
    if (!before || !after) return false;
    if (active.matches(".daily-flow-task-title-input, .daily-flow-detail-title")) return before.title !== after.title;
    if (active.closest(".daily-flow-task-content-editor")) {
      return before.note !== after.note || JSON.stringify(before.subtasks) !== JSON.stringify(after.subtasks);
    }
    return false;
  }

  scheduleReload() {
    clearTimeout(this.reloadTimer);
    if (this.stopped) return;
    this.reloadTimer = setTimeout(async () => {
      if (this.deferTaskRefresh) {
        this.scheduleReload();
        return;
      }
      const changed = this.changedPaths;
      this.changedPaths = new Set();
      this.flushNote();
      const reload = this.pendingSave.then(async () => {
        const fresh = new VaultStore(this, { parseYaml, stringifyYaml });
        fresh.records = this.store.records;
        fresh.paths = this.store.paths;
        fresh.loaded = this.store.loaded;
        const data = await fresh.read(this.saved, changed.size ? changed : null);
        if (this.stopped || this.pendingSave !== reload || this.editingChangedContent(data)) {
          for (const path of changed) this.changedPaths.add(path);
          this.scheduleReload();
          return;
        }
        this.store = fresh;
        if (![...changed].some(p => p.startsWith(ATTACHMENTS))) {
          if (data === this.data) return;
          if (data.focusSessions !== this.data.focusSessions && JSON.stringify(data) === JSON.stringify(this.data)) {
            fresh.loaded = this.data;
            return;
          }
        }
        this.data = this.saved = data;
        this.desktopReminders?.check(data.tasks);
        this.refreshDataViews();
        this.syncCalendars();
      });
      this.pendingSave = reload;
      try {
        await reload;
      } catch (error) {
        if (this.pendingSave === reload) this.pendingSave = Promise.resolve();
        for (const path of changed) this.changedPaths.add(path);
        new Notice("DailyFlow 同步文件读取失败。" + error.message, 10000);
      }
    }, 450);
  }

  refreshDataViews() {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW)) {
      if (leaf.view instanceof DailyFlowView) leaf.view.renderAfterSync();
    }
    this.desktopFocus?.update(this.focusTimer.snapshot());
  }

  async setDesktopTaskData(data) {
    await this.setDailyData(data);
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW)) {
      if (leaf.view instanceof DailyFlowView && leaf.view.section !== "focus") leaf.view.renderAfterSync();
    }
  }

  flushNote() {
    const batch = this.pendingNote;
    if (!batch) return;
    this.pendingNote = null;
    clearTimeout(batch.idle);
    clearTimeout(batch.deadline);
    batch.release();
  }

  saveDrafts() {
    try {
      this.app.saveLocalStorage(NOTE_DRAFTS, this.noteDrafts.size ? [...this.noteDrafts] : null);
      return true;
    } catch {
      return false;
    }
  }

  async recoverNotes() {
    for (const [id, draft] of [...this.noteDrafts]) {
      if (this.stopped || this.noteDrafts.get(id) !== draft) continue;
      const task = this.data.tasks.find(item => item.id === id);
      if (task?.note !== draft.note) {
        if (task && task.note === draft.before) {
          await this.persist(core.updateTask(this.data, id, { note: draft.note }));
          this.refreshDataViews();
        } else {
          // Never overwrite an edit that arrived while this device was offline.
          const path = await this.store.availablePath("DailyFlow/Conflicts/" + Date.now() + "-draft.md");
          await this.store.create(path, draft.note);
          new Notice("未保存的正文已保留至 " + path, 10000);
        }
      }
      if (this.noteDrafts.get(id) === draft) this.noteDrafts.delete(id);
      this.saveDrafts();
    }
  }

  async persist(next, images, noteId) {
    if (this.pendingNote?.id !== noteId || images?.size) this.flushNote();
    let batch;
    if (noteId && !images?.size && this.noteDrafts) {
      const before = this.pendingNote?.draft.before ?? this.data.tasks.find(t => t.id === noteId).note;
      const note = next.tasks.find(t => t.id === noteId).note;
      const draft = { before, note };
      this.noteDrafts.set(noteId, draft);
      const durable = this.saveDrafts();
      batch = this.pendingNote;
      if (batch) {
        batch.next = this.data = next;
        batch.draft = draft;
        clearTimeout(batch.idle);
        if (durable) batch.idle = setTimeout(() => this.flushNote(), 180);
        else this.flushNote();
        return this.pendingSave;
      }
      batch = { id: noteId, draft, next };
      if (durable) {
        this.pendingNote = batch;
        batch.ready = new Promise(resolve => { batch.release = resolve; });
        batch.idle = setTimeout(() => this.flushNote(), 180);
        batch.deadline = setTimeout(() => this.flushNote(), 750);
      }
    }
    const previous = this.data;
    this.data = next;
    const write = this.pendingSave.then(async () => {
      if (batch) {
        await batch.ready;
        next = batch.next;
      }
      // A note must never reach the vault before its pasted files are verified.
      if (images?.size) {
        for (const [path, file] of images) {
          if (!next.tasks.some(task => task.note.includes(`![[${path}]]`))) continue;
          await this.store.writeAttachment(path, await file.arrayBuffer());
          images.delete(path);
        }
      }
      await this.store.save(previous, next);
      this.saved = next;
      if (batch && this.noteDrafts.get(noteId) === batch.draft) {
        this.noteDrafts.delete(noteId);
        this.saveDrafts();
      }
    });
    this.pendingSave = write;
    try {
      await write;
    } catch (error) {
      if (this.pendingSave === write) {
        this.flushNote();
        this.pendingSave = Promise.resolve();
        this.data = this.saved;
        new Notice("DailyFlow 保存失败。" + error.message, 10000);
        this.scheduleReload();
      }
      throw error;
    }
  }

  async setDailyData(data, images) {
    await this.persist(core.normalizeData(data, this.data), images);
    this.syncCalendars();
    this.desktopReminders?.check(this.data.tasks);
    if (this.focusTimer) this.focusTimer.defaultFocusMinutes = this.data.settings.defaultFocusMinutes;
  }

  refreshFocusViews({ timerOnly = false, pomodoroCompleted = false } = {}) {
    this.desktopFocus?.update(this.focusTimer.snapshot());
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_DAILY_FLOW)) {
      if (!(leaf.view instanceof DailyFlowView)) continue;
      if (leaf.view.section === "calendar" && (pomodoroCompleted ||
          (!timerOnly && this.data && leaf.view.calendarRecordCount !== this.data.focusSessions.length))) {
        if (leaf.view.activeTaskComposer || leaf.view.activeTaskDetailId) leaf.view.updateCalendarPomodoros();
        else leaf.view.render();
      }
      if (leaf.view.section !== "focus") continue;
      if (timerOnly) {
        const time = leaf.view.containerEl.querySelector(".daily-flow-focus-time");
        if (time) leaf.view.updateFocusClock(time);
      } else {
        leaf.view.render();
      }
    }
  }
}

class DailyFlowView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.section = "tasks";
    this.taskFilter = Platform.isMobile ? "next7" : "inbox";
    this.taskSidebarOpen = false;
    this.calendarMode = "month";
    this.mobileWeekTimeline = Platform.isMobile && plugin.app?.loadLocalStorage("daily-flow-week-layout") === "timeline";
    this.anchorDate = new Date();
    this.calendarSessionFresh = true;
    this.activeMonthDayListDate = null;
    this.monthRowHeight = 0;
    this.monthVisibleTaskCount = 6;
    this.calendarSnapTimers = {
      month: null,
      week: null
    };
    this.weekAllDayHeight = null;
    this.activeTaskDetailId = null;
    this.activeTaskComposer = null;
    this.activeImagePreview = null;
    this.imagePreviewScale = 1;
    this.imagePreviewOffset = { x: 0, y: 0 };
    this.contextMenuTaskId = null;
    this.contextMenuPosition = null;
    this.activeMarkdownEditor = null;
    this.taskListScrollPositions = new Map();
    this.quickTaskDrafts = new Map();
    this.pendingInlineTaskTitleFocusId = null;
  }

  getViewType() {
    return VIEW_TYPE_DAILY_FLOW;
  }

  getDisplayText() {
    return "DailyFlow";
  }

  getIcon() {
    return "calendar-check";
  }

  async onOpen() {
    this.closed = false;
    const root = this.containerEl.children[1];
    if (!this.plugin.data && !this.plugin.loadError) {
      root.textContent = "正在加载 DailyFlow…";
      // Restoring a saved tab must not hold up the rest of the workspace.
      this.plugin.ready.then(() => {
        if (!this.closed && !this.plugin.stopped) this.showLoadedView(root);
      });
      return;
    }
    this.showLoadedView(root);
  }

  showLoadedView(root) {
    if (this.plugin.loadError) {
      root.textContent = this.plugin.loadError;
      return;
    }
    this.focusMode = this.plugin.data.activeFocus?.mode || "pomodoro";
    this.focusTaskId = this.plugin.data.activeFocus?.taskId || null;
    if (this.focusTaskId?.startsWith("habit:")) this.focusTaskId = null;
    this.render();
  }

  async onClose() {
    this.closed = true;
    this.weekResizeObserver?.disconnect();
    this.clearCalendarSnapTimer("week");
    this.clearCalendarSnapTimer("month");
    this.stopComposerViewport?.();
    this.monthResizeObserver?.disconnect();
    this.closeFloatingPopup?.();
    this.destroyActiveMarkdownEditor();
  }

  renderAfterSync(protectMobileEditor = false) {
    const active = this.containerEl.ownerDocument?.activeElement;
    if ((!Platform.isDesktopApp && !protectMobileEditor) || !active || !this.containerEl.contains(active) ||
        !active.matches("input:not([type=checkbox]), textarea, [contenteditable=true]")) {
      this.render();
      return;
    }

    // A title or the Markdown editor may stay focused indefinitely. Leave its
    // draft and selection intact, then regroup the list after editing ends.
    const tasks = new Map(this.plugin.data.tasks.map(task => [task.id, task]));
    for (const row of this.containerEl.querySelectorAll(".daily-flow-task-row[data-task-id]")) {
      const task = tasks.get(row.dataset.taskId);
      const check = row.querySelector(".daily-flow-check");
      if (task && check && Boolean(check.checked) !== task.completed) check.replaceWith(this.renderTaskRowCheck(task));
    }
    const detail = this.containerEl.querySelector(".daily-flow-detail-check");
    const selected = tasks.get(this.activeTaskDetailId);
    if (detail && selected) detail.checked = selected.completed;
    for (const bar of this.containerEl.querySelectorAll("[data-pomodoro-task]")) {
      const task = tasks.get(bar.dataset.pomodoroTask);
      if (!task) continue;
      bar.classList.toggle("is-completed", task.completed);
      bar.classList.toggle("is-todo", !task.completed);
    }
    if (this.syncEditor === active) return;
    this.syncEditor = active;
    active.addEventListener("blur", () => {
      this.syncEditor = null;
      window.setTimeout(() => {
        if (!this.closed && active.isConnected) this.renderAfterSync();
      }, 0);
    }, { once: true });
  }

  habitUI() {
    return {
      app: this.plugin.app, store: this.plugin.habits, getIcon, Modal, Menu, timeField,
      view: this, mobile: Platform.isMobile, subscriptions: this.plugin.subscriptions,
      startFocus: async (habit, mode) => {
        const timer = this.plugin.focusTimer;
        if (timer.snapshot().activeFocus) return new Notice("已有专注正在进行，请先结束本次专注。");
        await timer.start({ mode, taskId: "habit:" + habit.id, taskTitle: habit.name });
        new Notice((mode === "pomodoro" ? "已开始番茄计时 · " : "已开始正计时 · ") + habit.name);
      },
      weekStart: this.plugin.data.settings.weekStartsOn,
      run: handler => Promise.resolve().then(handler).catch(error => new Notice("习惯操作失败，请检查文件或同步状态。" + error.message, 8000))
    };
  }

  render() {
    this.refreshHabits = null;
    this.calendarHabits = null;
    this.syncEditor = null;
    const weekScroll = this.containerEl.querySelector(".daily-flow-week-time-scroll");
    if (weekScroll) this.weekScrollTop = weekScroll.scrollTop;
    this.weekResizeObserver?.disconnect();
    this.clearCalendarSnapTimer("week");
    this.clearCalendarSnapTimer("month");
    this.stopComposerViewport?.();
    this.closeFloatingPopup?.();
    this.monthResizeObserver?.disconnect();
    this.rememberTaskListScrollPosition();
    this.destroyActiveMarkdownEditor();
    const root = this.containerEl.children[1];
    root.empty();
    root.addClass("daily-flow-root");

    const shell = createEl("div", "daily-flow-shell");
    if (Platform.isMobile) shell.addClass("daily-flow-mobile");
    root.appendChild(shell);

    shell.appendChild(this.renderMiddle());

    const main = createEl("main", "daily-flow-main");
    main.addClass(`is-${this.section}`);
    shell.appendChild(main);

    if (this.section === "calendar") {
      this.calendarHabits = calendarHabits(this, this.habitUI());
      this.refreshHabits = () => {
        if (this.calendarHabits || this.plugin.app.loadLocalStorage("daily-flow-habit-calendar") !== false) {
          this.renderAfterSync(true);
        }
      };
      this.renderCalendar(main);
    } else if (this.section === "focus") {
      this.renderFocus(main);
    } else if (this.section === "habits") {
      this.refreshHabits = renderHabits(main, this, this.habitUI());
    } else {
      this.renderTasks(main);
    }
    if (Platform.isMobile && (this.section === "tasks" || this.section === "calendar")) {
      const add = createButton("", "添加任务", false);
      add.addClass("daily-flow-mobile-add");
      add.appendChild(getIcon("plus"));
      add.addEventListener("click", () => this.openMobileQuickAdd());
      shell.appendChild(add);
    }
    this.renderTaskComposer(main);
    this.renderTaskContextMenu();
    this.renderImagePreview(main);
  }

  destroyActiveMarkdownEditor() {
    if (this.activeMarkdownEditor) {
      this.plugin.flushNote?.();
      this.activeMarkdownEditor.destroy();
      this.activeMarkdownEditor = null;
    }
  }

  renderMiddle() {
    const middle = createEl("aside", "daily-flow-middle");
    const title = createEl("div", "daily-flow-middle-title", "DailyFlow");
    middle.appendChild(title);

    if (Platform.isMobile) {
      const toggle = createButton("", "展开页面导航", false);
      toggle.addClass("daily-flow-mobile-nav-toggle");
      toggle.appendChild(getIcon("layout-grid"));
      toggle.setAttribute("aria-expanded", "false");
      toggle.addEventListener("click", () => {
        const expanded = middle.classList.toggle("is-expanded");
        const label = expanded ? "收起页面导航" : "展开页面导航";
        toggle.setAttribute("aria-expanded", String(expanded));
        toggle.setAttribute("aria-label", label);
        toggle.title = label;
      });
      middle.appendChild(toggle);
    }

    const navItems = [
      ["tasks", "任务", "check-square"],
      ["calendar", "日历", "calendar-days"],
      ["focus", "专注", "target"],
      ["habits", "习惯", "calendar-check"]
    ];

    for (const [section, label, icon] of navItems) {
      const item = createEl("button", "daily-flow-nav-item");
      item.setAttribute("title", label);
      item.setAttribute("aria-label", label);
      if (this.section === section) {
        item.addClass("is-active");
      }
      item.appendChild(section === "habits" ? getIcon(icon) : createTickTickIcon(icon));
      item.appendChild(createEl("span", "daily-flow-nav-label", label));
      item.addEventListener("click", () => {
        if (this.section === "calendar" && section !== "calendar") {
          this.calendarSessionFresh = true;
          this.closeMonthDayList();
        }
        if (section === "focus" && this.section !== "focus") {
          this.focusPanel = "month";
          this.pomodoroMonth = new Date();
          this.focusTrend = null;
          this.pomodoroExpanded = false;
        }
        this.taskHabit = null;
        this.section = section;
        if (Platform.isMobile) {
          this.taskSidebarOpen = false;
          this.mobileFocusHistory = false;
        }
        this.activeTaskDetailId = null;
        this.contextMenuTaskId = null;
        this.render();
      });
      middle.appendChild(item);
    }

    return middle;
  }

  renderQuickAdd(label) {
    const quick = createEl("form", "daily-flow-quick-add");
    const input = createEl("input");
    const filter = this.taskFilter;
    const draft = this.quickTaskDrafts.get(filter) || { title: "" };
    const dueDate = () => draft.dueDate === undefined ? core.formatLocalDate(new Date()) : draft.dueDate;
    input.value = draft.title;
    input.addEventListener("input", () => {
      draft.title = input.value;
      this.quickTaskDrafts.set(filter, draft);
    });
    input.placeholder = "添加任务";
    input.setAttribute("aria-label", `添加任务至“${label}”，回车即可创建`);

    const dateButton = createEl("button", "daily-flow-quick-date");
    dateButton.type = "button";
    const day = createEl("span", "daily-flow-quick-day");
    const dateLabel = createEl("span", "daily-flow-quick-date-label");
    dateButton.append(day, dateLabel, createTickTickIcon("chevron-down"));
    const updateDate = () => {
      const value = dueDate();
      const date = core.parseLocalDate(value);
      const now = new Date();
      const diff = date ? core.daysBetween(now, date) : null;
      let text = "无日期";
      if (date) {
        const compact = date.getFullYear() === now.getFullYear() ? value.slice(5) : value;
        text = ["今天", "明天", "后天"][diff] || (draft.schedule ? compact : chineseMonthDay(date, now));
      }
      day.textContent = date ? String(date.getDate()) : "";
      dateLabel.textContent = text + scheduleLabel(draft.schedule);
      dateButton.classList.toggle("is-undated", !date);
      dateButton.title = "设置日期和时间 · " + (value || "无日期") + scheduleLabel(draft.schedule);
      dateButton.setAttribute("aria-label", dateButton.title);
    };
    updateDate();
    input.addEventListener("focus", updateDate);
    dateButton.addEventListener("click", () => {
      this.renderDetailDatePicker(dateButton, dueDate(), (value, schedule, keepOpen) => {
        draft.dueDate = value;
        draft.schedule = schedule;
        this.quickTaskDrafts.set(filter, draft);
        updateDate();
        if (!keepOpen) input.focus();
      }, draft.schedule);
    });
    quick.append(createEl("span", "", "＋"), input, dateButton);
    input.addEventListener("keydown", event => {
      if (event.key !== "Enter") return;
      if (event.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      event.stopPropagation();
      quick.requestSubmit();
    });
    quick.addEventListener("submit", async event => {
      event.preventDefault();
      const title = input.value.trim();
      if (!title || input.readOnly) return;
      input.readOnly = true;
      dateButton.disabled = true;
      try {
        await this.plugin.setDailyData(core.createTask(this.plugin.data, {
          title, dueDate: dueDate(), schedule: draft.schedule
        }));
        this.quickTaskDrafts.delete(filter);
        if (this.section === "tasks" && this.taskFilter === filter) {
          this.render();
          this.containerEl.querySelector(".daily-flow-quick-add input")?.focus();
        }
      } catch (error) {
        input.readOnly = false;
        dateButton.disabled = false;
        new Notice("任务未保存，请重试。");
      }
    });
    return quick;
  }

  renderTasks(main) {
    const label = this.taskFilter === "today"
      ? "今天"
      : this.taskFilter === "next7"
        ? "最近7天"
        : "收集箱";

    const board = createEl("div", "daily-flow-task-board");
    board.style.setProperty("--daily-flow-task-nav-width", `${this.getTaskNavPaneWidth()}px`);
    board.style.setProperty("--daily-flow-task-list-width", `${this.getTaskListPaneWidth()}px`);
    if (!this.taskSidebarOpen) board.addClass("is-sidebar-collapsed");
    if (Platform.isMobile) {
      const dismiss = createButton("", "收起清单", false);
      dismiss.addClass("daily-flow-sidebar-backdrop");
      dismiss.addEventListener("click", () => {
        this.taskSidebarOpen = false;
        this.render();
      });
      board.appendChild(dismiss);
    }
    board.appendChild(this.renderTaskSidebar());
    const navResizer = createEl("div", "daily-flow-task-nav-resizer");
    this.bindTaskNavResizer(board, navResizer);
    board.appendChild(navResizer);

    const list = createEl("div", "daily-flow-task-list-pane");
    list.appendChild(this.renderHeader(label, () => this.openTaskModal({ dueDate: this.defaultDueDateForFilter() })));
    list.appendChild(this.renderQuickAdd(label));
    const listScroll = createEl("div", "daily-flow-task-list-scroll");
    listScroll.dataset.filter = this.taskFilter;
    const listScrollTop = this.taskListScrollPositions.get(this.taskFilter) || 0;

    if (this.taskFilter === "inbox") {
      const groups = core.groupInboxTasks(this.plugin.data.tasks);
      this.renderTaskGroup(listScroll, "overdue", "已过期", groups.overdue);
      this.renderTaskGroup(listScroll, "today", "今天", groups.today);
      this.renderTaskGroup(listScroll, "tomorrow", "明天", groups.tomorrow);
      this.renderTaskGroup(listScroll, "next7", "最近7天", groups.next7);
      this.renderTaskGroup(listScroll, "future", "更远", groups.future);
      this.renderTaskGroup(listScroll, "noDate", "无日期", groups.noDate);
    } else if (this.taskFilter === "today") {
      const groups = core.groupInboxTasks(this.plugin.data.tasks);
      this.renderTaskGroup(listScroll, "overdue", "已过期", groups.overdue);
      this.renderTaskGroup(listScroll, "today", "今天", groups.today);
    } else {
      if (Platform.isMobile) {
        const groups = core.groupInboxTasks(this.plugin.data.tasks);
        this.renderTaskGroup(listScroll, "overdue", "已过期", groups.overdue);
        this.renderTaskGroup(listScroll, "today", "今天", groups.today);
      }
      const now = new Date();
      const upcoming = core.getNextDaysTasks(this.plugin.data.tasks, 7, now);
      for (let offset = Platform.isMobile ? 1 : 0; offset <= 7; offset++) {
        const date = core.formatLocalDate(core.addDays(now, offset));
        const dayLabel = date.startsWith(now.getFullYear() + "-") ? date.slice(5) : date;
        const title = offset === 0 ? "今天" : offset === 1 ? "明天" : dayLabel;
        this.renderTaskGroup(listScroll, date, title + "，" + this.weekdayLabelForDate(date),
          upcoming.filter(task => task.dueDate === date));
      }
    }

    const detailResizer = createEl("div", "daily-flow-task-resizer");
    this.bindTaskListResizer(board, detailResizer);
    board.append(list, detailResizer);
    this.refreshHabits = renderHabitTasks(listScroll, this, this.habitUI(), board);
    if (this.plugin.data.settings.showCompletedTasks) {
      this.renderTaskGroup(listScroll, "completed", "已完成", core.sortTasks(this.plugin.data.tasks.filter((task) => task.completed)));
    }
    if (Platform.isMobile && !listScroll.querySelector(":scope > :not(.dfh-tasks:empty)")) {
      listScroll.appendChild(createEl("p", "daily-flow-empty", "暂无任务"));
    }
    list.appendChild(listScroll);
    this.renderTaskDetail(board, "panel");
    main.appendChild(board);
    listScroll.scrollTop = listScrollTop;
  }

  rememberTaskListScrollPosition() {
    const listScroll = this.containerEl.querySelector(".daily-flow-task-list-scroll");
    const filter = listScroll?.dataset.filter;
    if (filter) {
      this.taskListScrollPositions.set(filter, listScroll.scrollTop);
    }
  }

  renderTaskSidebar() {
    const sidebar = createEl("aside", "daily-flow-task-sidebar");
    const todayCount = core.getTodayTasks(this.plugin.data.tasks).length;
    const weekCount = core.getNextDaysTasks(this.plugin.data.tasks, 7).length
      + (Platform.isMobile ? core.groupInboxTasks(this.plugin.data.tasks).overdue.length : 0);
    const inboxCount = this.plugin.data.tasks.filter((task) => !task.completed).length;
    const items = [
      ["today", "calendar-day", "今天", todayCount],
      ["next7", "calendar-week", "最近7天", weekCount],
      ["inbox", "inbox", "收集箱", inboxCount]
    ];
    for (const [filter, icon, label, count] of items) {
      const item = createEl("button", "daily-flow-task-sidebar-item");
      if (this.taskFilter === filter) {
        item.addClass("is-active");
      }
      item.appendChild(createTickTickIcon(icon));
      item.appendChild(createEl("span", "daily-flow-task-sidebar-label", label));
      item.appendChild(createEl("span", "daily-flow-task-sidebar-count", String(count)));
      item.addEventListener("click", () => {
        this.taskHabit = null;
        this.taskFilter = filter;
        if (Platform.isMobile) this.taskSidebarOpen = false;
        this.activeTaskDetailId = null;
        this.contextMenuTaskId = null;
        this.render();
      });
      sidebar.appendChild(item);
    }

    sidebar.appendChild(createEl("div", "daily-flow-task-sidebar-divider"));
    sidebar.appendChild(createEl("div", "daily-flow-task-sidebar-heading", "清单"));
    sidebar.appendChild(createEl("p", "daily-flow-task-sidebar-hint", "用清单整理任务和笔记。"));
    sidebar.appendChild(createEl("div", "daily-flow-task-sidebar-heading", "过滤器"));
    sidebar.appendChild(createEl("p", "daily-flow-task-sidebar-hint", "按清单、日期、优先级或标签筛选任务。"));
    sidebar.appendChild(createEl("div", "daily-flow-task-sidebar-heading", "标签"));
    sidebar.appendChild(createEl("p", "daily-flow-task-sidebar-hint", "添加任务时输入 # 可选择标签。"));
    sidebar.appendChild(createEl("div", "daily-flow-task-sidebar-spacer"));

    const completed = createEl("button", "daily-flow-task-sidebar-item");
    completed.appendChild(createTickTickIcon("check-circle"));
    completed.appendChild(createEl("span", "daily-flow-task-sidebar-label", "已完成"));
    completed.addEventListener("click", async () => {
      await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
        showCompletedTasks: !this.plugin.data.settings.showCompletedTasks
      }));
      this.render();
    });
    sidebar.appendChild(completed);

    const trash = createEl("button", "daily-flow-task-sidebar-item");
    trash.appendChild(createTickTickIcon("trash"));
    trash.appendChild(createEl("span", "daily-flow-task-sidebar-label", "垃圾桶"));
    trash.disabled = true;
    sidebar.appendChild(trash);
    return sidebar;
  }

  getTaskNavPaneWidth() {
    return clampTaskNavPaneWidth(this.plugin.data.settings.taskNavPaneWidth);
  }

  getTaskListPaneWidth() {
    return clampTaskListPaneWidth(this.plugin.data.settings.taskListPaneWidth);
  }

  bindTaskNavResizer(board, resizer) {
    resizer.setAttribute("role", "separator");
    resizer.setAttribute("aria-orientation", "vertical");
    resizer.setAttribute("title", "调整清单栏宽度");
    resizer.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = this.getTaskNavPaneWidth();
      let nextWidth = startWidth;
      board.addClass("is-resizing");

      const onMove = (moveEvent) => {
        nextWidth = clampTaskNavPaneWidth(startWidth + moveEvent.clientX - startX);
        board.style.setProperty("--daily-flow-task-nav-width", `${nextWidth}px`);
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        board.removeClass("is-resizing");
        this.saveTaskNavPaneWidth(nextWidth);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  bindTaskListResizer(board, resizer) {
    resizer.setAttribute("role", "separator");
    resizer.setAttribute("aria-orientation", "vertical");
    resizer.setAttribute("title", "调整任务列表宽度");
    resizer.addEventListener("mousedown", (event) => {
      event.preventDefault();
      const startX = event.clientX;
      const startWidth = this.getTaskListPaneWidth();
      let nextWidth = startWidth;
      board.addClass("is-resizing");

      const onMove = (moveEvent) => {
        nextWidth = clampTaskListPaneWidth(startWidth + moveEvent.clientX - startX);
        board.style.setProperty("--daily-flow-task-list-width", `${nextWidth}px`);
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        board.removeClass("is-resizing");
        this.saveTaskListPaneWidth(nextWidth);
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  async saveTaskListPaneWidth(width) {
    await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
      taskListPaneWidth: clampTaskListPaneWidth(width)
    }));
  }

  async saveTaskNavPaneWidth(width) {
    await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
      taskNavPaneWidth: clampTaskNavPaneWidth(width)
    }));
  }

  mobileMenuButton(icon, label, items) {
    const button = createButton("", label, false);
    button.appendChild(getIcon(icon));
    button.addEventListener("click", () => {
      const menu = new Menu();
      for (const [title, action] of items) menu.addItem(item => item.setTitle(title).onClick(action));
      const rect = button.getBoundingClientRect();
      menu.showAtPosition({ x: rect.left, y: rect.bottom });
    });
    return button;
  }

  renderHeader(title, onAdd) {
    const header = createEl("header", "daily-flow-header");
    if (Platform.isMobile && this.section === "calendar") {
      header.appendChild(this.mobileMenuButton("calendar-days", "日历视图", [
        ["月视图", () => this.switchCalendarMode("month")],
        ["周视图", () => this.switchCalendarMode("week")]
      ]));
    }
    if (this.section === "tasks") {
      const toggle = createEl("button", "daily-flow-icon-button daily-flow-sidebar-toggle");
      const sync = () => {
        toggle.replaceChildren(getIcon(Platform.isMobile ? "menu" : this.taskSidebarOpen ? "panel-left-close" : "panel-left-open"));
        toggle.title = this.taskSidebarOpen ? "折叠清单栏" : "展开清单栏";
        toggle.setAttribute("aria-label", toggle.title);
        toggle.setAttribute("aria-expanded", String(this.taskSidebarOpen));
      };
      toggle.addEventListener("click", () => {
        this.taskSidebarOpen = !this.taskSidebarOpen;
        header.closest(".daily-flow-task-board").classList.toggle("is-sidebar-collapsed", !this.taskSidebarOpen);
        sync();
      });
      sync();
      header.appendChild(toggle);
    }
    header.appendChild(createEl("h2", "", title));

    const actions = createEl("div", "daily-flow-header-actions");
    if (Platform.isMobile) {
      const items = this.section === "calendar" ? [
        ["上一个" + (this.calendarMode === "month" ? "月" : "星期"), () => this.moveCalendar(-1)],
        ["今天", () => { this.resetCalendarViewport(); this.render(); }],
        ["下一个" + (this.calendarMode === "month" ? "月" : "星期"), () => this.moveCalendar(1)]
      ] : [[this.plugin.data.settings.showCompletedTasks ? "隐藏已完成任务" : "显示已完成任务", async () => {
        await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
          showCompletedTasks: !this.plugin.data.settings.showCompletedTasks
        }));
        this.render();
      }]];
      if (this.section === "calendar" && this.calendarMode === "week") {
        const toggle = createButton("", this.mobileWeekTimeline ? "切换到两列周览" : "切换到周时间轴", false);
        toggle.appendChild(getIcon(this.mobileWeekTimeline ? "calendar-days" : "panels-top-left"));
        toggle.addEventListener("click", () => {
          this.mobileWeekTimeline = !this.mobileWeekTimeline;
          this.plugin.app.saveLocalStorage("daily-flow-week-layout", this.mobileWeekTimeline ? "timeline" : "overview");
          this.render();
        });
        actions.appendChild(toggle);
      }
      actions.appendChild(this.mobileMenuButton("ellipsis", "更多操作", items));
      header.appendChild(actions);
      return header;
    }

    const add = createButton("+", "添加任务", false);
    add.addEventListener("click", onAdd);
    actions.appendChild(add);
    if (this.section === "calendar") {
      const mode = createEl("select", "daily-flow-select");
      for (const value of ["month", "week"]) {
        const option = createEl("option", "", value === "month" ? "月" : "周");
        option.value = value;
        option.selected = this.calendarMode === value;
        mode.appendChild(option);
      }
      mode.addEventListener("change", () => this.switchCalendarMode(mode.value));

      const previous = createButton("‹", "上一个", false);
      previous.addEventListener("click", () => this.moveCalendar(-1));
      const today = createEl("button", "daily-flow-text-button", "今天");
      today.addEventListener("click", () => {
        this.resetCalendarViewport(this.calendarMode);
        this.render();
      });
      const next = createButton("›", "下一个", false);
      next.addEventListener("click", () => this.moveCalendar(1));

      actions.appendChild(mode);
      actions.appendChild(previous);
      actions.appendChild(today);
      actions.appendChild(next);
    }

    header.appendChild(actions);
    return header;
  }

  switchCalendarMode(mode) {
    this.clearCalendarSnapTimer("week");
    this.clearCalendarSnapTimer("month");
    this.calendarMode = mode;
    this.calendarSessionFresh = true;
    this.closeMonthDayList();
    this.render();
  }

  renderTaskGroup(container, key, title, tasks) {
    if (tasks.length === 0 && title !== "收集箱") {
      return;
    }

    const section = createEl("section", "daily-flow-task-group");
    if (key === "today" || key === "tomorrow") {
      section.dataset.date = tasks[0].dueDate;
      if (this.taskFilter === "inbox") title += "，" + this.weekdayLabelForDate(section.dataset.date);
    } else if (core.parseLocalDate(key)) section.dataset.date = key;
    const groupId = `${this.taskFilter}:${key}`;
    const collapsedTaskGroups = new Set(this.plugin.data.settings.collapsedTaskGroups);
    const isCollapsed = collapsedTaskGroups.has(groupId);
    const toggle = createEl("button", "daily-flow-task-group-toggle");
    toggle.setAttribute("aria-expanded", String(!isCollapsed));
    toggle.appendChild(createTickTickIcon(isCollapsed ? "chevron-right" : "chevron-down"));
    toggle.appendChild(createEl("span", "daily-flow-task-group-title", title));
    toggle.appendChild(createEl("span", "daily-flow-task-group-count", String(tasks.length)));
    toggle.addEventListener("click", async () => {
      if (isCollapsed) {
        collapsedTaskGroups.delete(groupId);
      } else {
        collapsedTaskGroups.add(groupId);
      }
      await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
        collapsedTaskGroups: [...collapsedTaskGroups]
      }));
      this.render();
    });
    section.appendChild(toggle);

    if (!isCollapsed && tasks.length === 0) {
      section.appendChild(createEl("p", "daily-flow-empty", "暂无任务"));
    }

    if (!isCollapsed) {
      for (const task of tasks) {
        section.appendChild(this.renderTaskRow(task));
      }
    }

    container.appendChild(section);
  }

  renderTaskRow(task) {
    const row = createEl("div", "daily-flow-task-row");
    if (task.id === this.activeTaskDetailId) {
      row.addClass("is-selected");
    }
    row.dataset.taskId = task.id;
    const handle = dragHandle("拖动待办");
    row.appendChild(handle);
    const locate = (hit, y) => {
      const header = hit.closest(".daily-flow-task-group-toggle");
      const section = header?.parentElement;
      if (section?.dataset.date && section !== row.parentElement && !task.completed &&
          this.containerEl.contains(section)) {
        return { element: header, dueDate: section.dataset.date, hint: section.dataset.date + " · " + task.title };
      }
      const target = rowDestination(row, hit, y);
      if (!target || !this.containerEl.contains(target.element)) return;
      if (target.element.parentElement !== row.parentElement) {
        if (task.completed) return;
        const other = this.plugin.data.tasks.find(item => item.id === target.element.dataset.taskId);
        if (!other?.dueDate || other.completed) return;
        target.dueDate = other.dueDate;
        target.hint = other.dueDate + " · " + task.title;
      }
      return target;
    };
    const move = async ({ element, side, dueDate }) => {
      if (!element.dataset.taskId) {
        try { await this.setTaskDueDate(task, dueDate); }
        catch { new Notice("待办日期未保存，请重试。"); }
        return;
      }
      const ids = Array.from(element.parentElement.querySelectorAll("[data-task-id]"), el => el.dataset.taskId);
      const others = ids.filter(id => id !== task.id);
      const index = others.indexOf(element.dataset.taskId) + Number(side === "after");
      if (index === ids.indexOf(task.id)) return;
      try { await this.plugin.setDailyData(core.moveTask(this.plugin.data, task.id, ids, index, dueDate)); }
      catch { new Notice("待办排序未保存，请重试。"); }
      this.render();
    };
    if (!Platform.isMobile || task.id !== this.activeTaskDetailId) {
      bindTaskDrag(Platform.isMobile ? row : handle, task.title, locate, move);
    }
    row.addEventListener("contextmenu", (event) => {
      if (!event.defaultPrevented) this.openTaskContextMenu(task, event);
    });
    const checkbox = this.renderTaskRowCheck(task);

    let body;
    if (task.id === this.activeTaskDetailId) {
      body = this.renderInlineTaskTitle(task);
    } else {
      body = createEl("button", "daily-flow-task-body");
      body.appendChild(createEl("span", "daily-flow-task-title", task.title));
      if (task.note) {
        const excerpt = task.note.replace(/!\[\[DailyFlow\/Attachments\/[^\]\n]+\]\]/g, "[图片]");
        body.setAttribute("title", excerpt);
        body.appendChild(createEl("span", "daily-flow-task-excerpt", excerpt.trim().split(/\r?\n/)[0]));
      }
      body.addEventListener("click", () => this.openTaskDetail(task));
    }

    const overdueDays = this.taskOverdueDays(task);
    const date = createEl("button", "daily-flow-task-date", this.taskDateLabel(task));
    if (overdueDays) {
      date.addClass("is-overdue");
    } else if (core.isToday(task.dueDate)) {
      date.addClass("is-today");
    }
    date.setAttribute("aria-label", date.textContent ? `编辑日期和时间 · ${date.textContent}` : "设置日期和时间");
    date.addEventListener("click", () => this.openTaskDatePicker(date, task.id));

    const timer = createButton("◎", "专注此任务", false);
    timer.addEventListener("click", () => this.startFocusForTask(task.id));

    row.appendChild(checkbox);
    row.appendChild(body);
    row.appendChild(date);
    if (!Platform.isMobile) row.appendChild(timer);
    return row;
  }

  renderTaskRowCheck(task) {
    let checkbox;
    if (!task.completed && this.hasTaskChildContent(task)) {
      checkbox = createEl("button", "daily-flow-check daily-flow-task-content-check");
      checkbox.setAttribute("role", "checkbox");
      checkbox.setAttribute("aria-checked", "false");
      checkbox.setAttribute("aria-label", "完成任务");
      checkbox.appendChild(createTickTickIcon("task-content"));
      checkbox.addEventListener("click", async () => {
        await this.plugin.setDailyData(core.completeTask(this.plugin.data, task.id, true));
        this.render();
      });
    } else {
      checkbox = createEl("input", "daily-flow-check");
      checkbox.type = "checkbox";
      checkbox.checked = task.completed;
      checkbox.addEventListener("change", async () => {
        await this.plugin.setDailyData(core.completeTask(this.plugin.data, task.id, checkbox.checked));
        this.render();
      });
    }

    return checkbox;
  }

  renderInlineTaskTitle(task) {
    const input = createEl("input", "daily-flow-task-title-input");
    input.type = "text";
    input.value = task.title;
    if (this.pendingInlineTaskTitleFocusId === task.id) {
      this.pendingInlineTaskTitleFocusId = null;
      window.requestAnimationFrame(() => {
        input.focus();
        input.setSelectionRange(input.value.length, input.value.length);
      });
    }

    this.bindTaskRowEditor(input, task, false);
    return input;
  }

  bindTaskRowEditor(input, task, isNew) {
    let taskId = isNew ? null : task.id;
    let savedTitle = isNew ? "" : task.title;
    let latestTitle = savedTitle;
    let pending = Promise.resolve();
    let finishing = false;

    // Each write reads the latest title after the previous save has settled.
    const saveTitle = () => {
      latestTitle = input.value.trim();
      const write = pending.then(async () => {
        const title = latestTitle;
        if (!title || title === savedTitle) return;
        let data;
        let id = taskId;
        if (id) {
          data = core.updateTask(this.plugin.data, id, { title });
        } else {
          data = core.createTask(this.plugin.data, { title, dueDate: task.dueDate, afterTaskId: task.id });
          const anchorIndex = data.tasks.findIndex(item => item.id === task.id);
          if (anchorIndex < 0) throw new Error("原待办已移除，无法在其下方新增。");
          id = data.tasks[anchorIndex + 1].id;
        }
        await this.plugin.setDailyData(data);
        taskId = id;
        savedTitle = title;
        if (input.isConnected && this.activeTaskDetailId === id) {
          const detail = this.containerEl.querySelector(".daily-flow-detail-title");
          if (detail && detail !== detail.ownerDocument.activeElement) {
            detail.defaultValue = detail.value = title;
          }
        }
      });
      pending = write.catch(() => new Notice("待办未保存，请重试。"));
      return write;
    };

    input.addEventListener("input", event => {
      if (!event.isComposing) saveTitle();
    });
    input.addEventListener("compositionend", saveTitle);

    const finish = async addNext => {
      if (finishing) return;
      finishing = true;
      try {
        await saveTitle();
        if (!input.isConnected) return;
        if (addNext && taskId && input === input.ownerDocument.activeElement) {
          this.activeTaskDetailId = null;
          this.render();
          this.openNextTaskRow(taskId);
        } else if (isNew) {
          const row = input.closest(".daily-flow-task-row");
          const saved = this.plugin.data.tasks.find(item => item.id === taskId);
          if (saved) row.replaceWith(this.renderTaskRow(saved));
          else row.remove();
        } else {
          input.value = savedTitle;
        }
      } catch {
        // The save queue reports failures and keeps the editor available for retry.
      } finally {
        finishing = false;
      }
    };
    input.addEventListener("keydown", event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) void finish(true);
      } else if (event.key === "Escape") {
        event.preventDefault();
        input.blur();
      }
    });
    input.addEventListener("blur", () => { void finish(false); });
  }

  openNextTaskRow(anchorId) {
    const anchor = this.containerEl.querySelector(`.daily-flow-task-row[data-task-id="${CSS.escape(anchorId)}"]`);
    const task = this.plugin.data.tasks.find(item => item.id === anchorId);
    if (!anchor || !task) return;
    const row = createEl("div", "daily-flow-task-row daily-flow-new-task-row");
    const input = createEl("input", "daily-flow-task-title-input");
    input.type = "text";
    input.placeholder = "添加待办";
    input.setAttribute("aria-label", "新增待办标题");
    row.append(createEl("span", "daily-flow-draft-check"), input);
    anchor.after(row);
    this.bindTaskRowEditor(input, task, true);
    input.focus();
  }

  openTaskContextMenu(task, event) {
    event.preventDefault();
    event.stopPropagation();
    this.closeFloatingPopup?.();
    this.contextMenuTaskId = task.id;
    this.contextMenuPosition = { x: event.clientX, y: event.clientY };
    if (this.section === "calendar") return this.renderTaskContextMenu();
    this.activeTaskDetailId = task.id;
    this.render();
  }

  renderTaskContextMenu() {
    if (!this.contextMenuTaskId || !this.contextMenuPosition) {
      return;
    }
    const task = this.plugin.data.tasks.find((item) => item.id === this.contextMenuTaskId);
    if (!task) {
      this.contextMenuTaskId = null;
      return;
    }

    const menu = createEl("div", "daily-flow-task-context-menu");
    menu.addEventListener("click", (event) => event.stopPropagation());
    const closeMenu = () => {
      this.contextMenuTaskId = null;
      this.contextMenuPosition = null;
      this.render();
    };

    menu.appendChild(createEl("div", "daily-flow-context-label", "日期"));
    const dateRow = createEl("div", "daily-flow-context-date-row");
    const dateActions = [
      ["sun", "设为今天", () => this.setTaskDueDate(task, core.formatLocalDate(new Date()))],
      ["sunrise", "设为明天", () => this.setTaskDueDate(task, core.formatLocalDate(core.addDays(new Date(), 1)))],
      ["calendar-plus", "设为七天后", () => this.setTaskDueDate(task, core.formatLocalDate(core.addDays(new Date(), 7)))],
      ["calendar-days", "自定义日期", event => {
        const anchor = event.currentTarget.getBoundingClientRect();
        this.openTaskDatePicker(anchor, task.id);
      }],
      ["calendar-x", "清除日期", () => this.setTaskDueDate(task, null)]
    ];
    for (const [icon, label, action] of dateActions) {
      const button = createEl("button", "daily-flow-context-date-button");
      button.setAttribute("aria-label", label);
      button.setAttribute("title", label);
      button.appendChild(createTickTickIcon(icon));
      button.addEventListener("click", action);
      dateRow.appendChild(button);
    }
    menu.appendChild(dateRow);

    menu.appendChild(createEl("div", "daily-flow-context-label", "优先级"));
    const priorityRow = createEl("div", "daily-flow-context-priority-row");
    for (const color of ["red", "amber", "blue", "gray"]) {
      const button = createEl("button", `daily-flow-context-priority is-${color} daily-flow-context-placeholder`);
      button.appendChild(createTickTickIcon("flag"));
      button.disabled = true;
      priorityRow.appendChild(button);
    }
    menu.appendChild(priorityRow);

    const addItem = (icon, label, action, disabled = false, arrow = false) => {
      const item = createEl("button", disabled ? "daily-flow-context-item daily-flow-context-placeholder" : "daily-flow-context-item");
      item.appendChild(createTickTickIcon(icon));
      item.appendChild(createEl("span", "", label));
      if (arrow) {
        item.appendChild(createEl("span", "daily-flow-context-arrow", "›"));
      }
      item.disabled = disabled;
      if (action) {
        item.addEventListener("click", async () => {
          await action();
          closeMenu();
        });
      }
      menu.appendChild(item);
    };

    addItem("subtask", "添加子任务", null, true);
    addItem("pin", "置顶", null, true);
    addItem("archive-x", "放弃", null, true);
    addItem("move-right", "移动到", null, true, true);
    addItem("tag", "标签", null, true, true);
    addItem("target", "开始专注", () => this.startFocusForTask(task.id), false, true);
    addItem("copy", "创建副本", null, true);
    addItem("link", "复制链接", null, true);
    addItem("sticky-note", "打开便签", null, true);
    addItem("trash", "删除", async () => {
      await this.plugin.setDailyData(core.deleteTask(this.plugin.data, task.id));
      if (this.activeTaskDetailId === task.id) {
        this.activeTaskDetailId = null;
      }
    });

    const { x, y } = this.contextMenuPosition;
    this.showFloatingPopup(menu, { left: x, right: x, top: y, bottom: y }, false, () => {
      this.contextMenuTaskId = null;
      this.contextMenuPosition = null;
    });
  }

  showFloatingPopup(panel, anchor, alignEnd = false, onClose) {
    const toggleOff = this.popupAnchor === anchor;
    this.closeFloatingPopup?.();
    if (toggleOff) return;
    const main = this.containerEl.querySelector(".daily-flow-main");
    const doc = main.ownerDocument;
    main.appendChild(panel);
    panel.classList.add("daily-flow-floating-popup");
    const place = () => {
      const frame = main.getBoundingClientRect();
      const rect = typeof anchor === "function" ? anchor() : anchor.getBoundingClientRect?.() || anchor;
      if (!rect) return;
      const gap = 6;
      let x = (alignEnd ? rect.right - panel.offsetWidth : rect.left) - frame.left;
      const below = rect.bottom - frame.top + gap;
      const above = rect.top - frame.top - gap - panel.offsetHeight;
      let y = below + panel.offsetHeight <= main.clientHeight - gap ? below : above;
      if (anchor.classList?.contains("daily-flow-calendar-habit")) {
        const space = panel.offsetWidth + gap * 2;
        if (frame.right - rect.right >= space || rect.left - frame.left >= space) {
          x = (frame.right - rect.right >= space ? rect.right + gap : rect.left - gap - panel.offsetWidth) - frame.left;
          y = rect.top - frame.top;
        }
      }
      const clamp = (value, max) => Math.max(gap, Math.min(value, max - gap));
      panel.style.left = `${main.scrollLeft + clamp(x, main.clientWidth - panel.offsetWidth)}px`;
      panel.style.top = `${main.scrollTop + clamp(y, main.clientHeight - panel.offsetHeight)}px`;
    };
    const outside = event => {
      // Let the mobile backdrop dismiss the picker without also submitting the draft.
      if (Platform.isMobile && event.target.classList?.contains("daily-flow-composer-layer")) return;
      if (!panel.contains(event.target) && !anchor.contains?.(event.target)) close();
    };
    const escape = event => {
      if (event.key !== "Escape") return;
      if (event.target.closest?.(".daily-flow-time-field")) return;
      event.preventDefault();
      event.stopPropagation();
      close();
      anchor.focus?.();
    };
    const observer = new ResizeObserver(place);
    const close = () => {
      observer.disconnect();
      doc.removeEventListener("pointerdown", outside, true);
      doc.removeEventListener("keydown", escape, true);
      doc.removeEventListener("scroll", place, true);
      this.popupAnchor = null;
      this.closeFloatingPopup = null;
      panel.querySelector(".daily-flow-time-field :focus")?.blur();
      panel.remove();
      onClose?.();
    };
    this.popupAnchor = anchor;
    this.closeFloatingPopup = close;
    doc.addEventListener("pointerdown", outside, true);
    doc.addEventListener("keydown", escape, true);
    doc.addEventListener("scroll", place, true);
    observer.observe(main);
    observer.observe(panel);
    if (typeof anchor !== "function") place();
  }

  openTaskDatePicker(anchor, taskId) {
    const task = this.plugin.data.tasks.find(item => item.id === taskId);
    if (!task) return;
    this.renderDetailDatePicker(anchor, task.dueDate,
      (value, schedule, keepOpen) => this.setTaskDueDate(task, value, schedule, keepOpen), task.schedule);
  }

  async setTaskDueDate(task, dueDate, schedule = task.schedule, keepOpen = false) {
    const current = this.plugin.data.tasks.find(item => item.id === task.id);
    if (!current) return;
    if (schedule && current.schedule) schedule = { ...schedule, key: current.schedule.key };
    await this.plugin.setDailyData(core.updateTask(this.plugin.data, task.id, { dueDate, schedule }));
    if (keepOpen) {
      const updated = this.plugin.data.tasks.find(item => item.id === task.id);
      const date = this.containerEl.querySelector(`.daily-flow-task-row[data-task-id="${CSS.escape(task.id)}"] .daily-flow-task-date`);
      if (date && updated) {
        date.textContent = this.taskDateLabel(updated);
        date.setAttribute("aria-label", `编辑日期和时间 · ${date.textContent}`);
      }
      if (this.activeTaskDetailId === task.id) {
        const label = this.containerEl.querySelector(".daily-flow-detail-date-text");
        if (label && updated) label.textContent = this.taskDetailDateLabel(updated) + scheduleLabel(updated.schedule);
      }
      return;
    }
    this.contextMenuTaskId = null;
    this.contextMenuPosition = null;
    this.render();
  }

  taskDateLabel(task) {
    if (!task.dueDate) {
      return "";
    }
    if (core.isToday(task.dueDate)) return task.schedule?.start || "今天";
    if (Platform.isMobile) {
      const due = core.parseLocalDate(task.dueDate);
      if (due) return due.toLocaleDateString("zh-CN", {
        month: "long", day: "numeric", ...(due.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {})
      });
    }
    if (task.dueDate.slice(0, 4) !== String(new Date().getFullYear())) return task.dueDate;
    const overdueDays = this.taskOverdueDays(task);
    if (overdueDays) {
      return `过期 ${overdueDays} 天`;
    }
    return task.dueDate.slice(5);
  }

  taskOverdueDays(task) {
    if (!task.dueDate || task.completed) {
      return 0;
    }
    const due = core.parseLocalDate(task.dueDate);
    const today = core.parseLocalDate(core.formatLocalDate(new Date()));
    if (!due || !today || due >= today) {
      return 0;
    }
    return Math.max(1, Math.round((today.getTime() - due.getTime()) / 86400000));
  }

  hasTaskChildContent(task) {
    return Boolean(
      task.note?.trim()
      || task.attachments?.length
      || task.subtasks?.length
    );
  }

  renderCalendar(main) {
    if (this.calendarSessionFresh) {
      this.resetCalendarViewport(this.calendarMode);
      this.calendarSessionFresh = false;
    }
    this.calendarRecordCount = this.plugin.data.focusSessions.length;
    this.calendarFocus = focusByDate(this.plugin.data);
    if (!Platform.isMobile) main.addEventListener("contextmenu", event => this.openCalendarContextMenu(event));

    const titleDate = this.calendarMode === "month"
      ? this.visibleCalendarMonth()
      : Platform.isMobile ? this.mobileWeekMonth : this.anchorDate;
    const heading = this.calendarHeading(titleDate);
    main.appendChild(this.renderHeader(heading, () => this.openTaskModal({ dueDate: core.formatLocalDate(this.anchorDate) })));

    if (this.calendarMode === "month") {
      this.renderMonth(main);
    } else if (Platform.isMobile && !this.mobileWeekTimeline) {
      this.renderWeekOverview(main);
    } else {
      this.renderWeek(main);
    }
    this.renderMonthDayList(main);
    this.updateCalendarPomodoros();
    this.renderTaskDetail(main, "popover");
  }

  visibleCalendarMonth() {
    return core.parseLocalDate(this.mobileAgendaDate) || core.addDays(this.anchorDate, 14);
  }

  calendarHeading(date) {
    const title = Platform.isMobile && date.getFullYear() === new Date().getFullYear()
      ? date.toLocaleDateString("zh-CN", { month: "long" })
      : `${date.getFullYear()}年${date.getMonth() + 1}月`;
    return !Platform.isMobile && this.calendarMode === "week"
      ? title + " · 第" + this.isoWeekNumber(core.addDays(date, 3)) + "周" : title;
  }

  subscribedEvents(date) {
    return this.plugin.subscriptions?.events.get(date) || [];
  }

  subscriptionBar(entry, style = "daily-flow-week-task") {
    const bar = createEl("button", style + " daily-flow-subscribed-event");
    const time = entry.start == null ? "全天" : clock(entry.start) + (entry.end == null ? "" : "–" + clock(entry.end));
    bar.appendChild(createEl("span", "daily-flow-bar-title", entry.title));
    if (entry.start != null) bar.appendChild(createEl("time", "", clock(entry.start)));
    bar.title = [entry.title, entry.date, time, entry.calendar, "只读"].join(" · ");
    bar.setAttribute("aria-label", bar.title);
    bar.addEventListener("click", event => {
      event.stopPropagation();
      const card = createEl("div", "daily-flow-subscription-info");
      card.append(createEl("div", "", entry.title), createEl("small", "", entry.date + " · " + time),
        createEl("small", "", entry.calendar + " · 只读订阅"));
      this.showFloatingPopup(card, bar);
    });
    return bar;
  }

  calendarRows(date) {
    const tasks = this.tasksForDate(date);
    const habits = this.calendarHabits?.(date);
    if (!habits?.length) return tasks;
    return [...habits.filter(h => !h.completed), ...tasks, ...habits.filter(h => h.completed)];
  }

  calendarHabitBar(entry, cls) {
    const bar = createEl("button", cls + " daily-flow-calendar-habit " + (entry.completed ? "is-completed" : "is-todo"));
    bar.setAttribute("aria-label", entry.habit.name + (entry.completed ? "，已打卡" : "，待打卡"));
    const pin = getIcon("map-pin");
    const mark = document.createElementNS("http://www.w3.org/2000/svg", "path");
    mark.setAttribute("d", entry.completed ? "M8 10l3 3 5-5" : "M12 5v5h3");
    pin.querySelector("circle")?.remove();
    pin.append(mark);
    bar.append(pin, createEl("span", "daily-flow-bar-title", entry.habit.name));
    if (!Platform.isMobile && !entry.habit.archived) {
      bar.addEventListener("contextmenu", event => {
        if (event.pointerType !== "touch") entry.context(event);
      });
    }
    bar.addEventListener("click", event => {
      event.stopPropagation();
      entry.open(bar);
    });
    return bar;
  }

  openCalendarContextMenu(event) {
    if (event.defaultPrevented || event.pointerType === "touch" || event.target.closest(".daily-flow-calendar-focus, .daily-flow-more-button, .daily-flow-subscribed-event, .daily-flow-calendar-habit")) return;
    const bar = event.target.closest("[data-pomodoro-task]");
    if (bar) {
      const task = this.plugin.data.tasks.find(item => item.id === bar.dataset.pomodoroTask);
      if (task) this.openTaskContextMenu(task, event);
      return;
    }
    const cell = event.target.closest(".daily-flow-day-cell, .daily-flow-week-column, .daily-flow-week-time-cell");
    if (!cell) return;
    event.preventDefault();
    event.stopPropagation();
    this.closeFloatingPopup?.();
    const anchor = cell.getBoundingClientRect();
    const schedule = cell.dataset.time ? { start: cell.dataset.time, end: "" } : null;
    const menu = createEl("div", "daily-flow-task-context-menu");
    const add = createEl("button", "daily-flow-context-item");
    add.append(getIcon("plus"), createEl("span", "", "添加任务" + scheduleLabel(schedule)));
    add.addEventListener("click", () => this.openTaskModal({ dueDate: cell.dataset.date, schedule, anchor }));
    menu.appendChild(add);
    this.showFloatingPopup(menu, { left: event.clientX, top: event.clientY, bottom: event.clientY });
  }

  updateCalendarPomodoros() {
    const { tasks, focusSessions } = this.plugin.data;
    this.calendarCounts = core.countPomodoros(focusSessions, tasks);
    this.fillCalendarPomodoros(this.containerEl);
  }

  fillCalendarPomodoros(root) {
    const { tasks, focusSessions } = this.plugin.data;
    const { byDate, byScheduledTask } = this.calendarCounts;
    for (const line of root.querySelectorAll("[data-pomodoro-date], [data-pomodoro-task]")) {
      line.querySelector(".daily-flow-pomodoro-count")?.remove();
      const { pomodoroDate: date, pomodoroTask: taskId } = line.dataset;
      const badge = appendPomodoroCount(line, taskId ? byScheduledTask.get(taskId) : byDate.get(date));
      if (!badge) continue;
      badge.addEventListener("click", event => {
        event.stopPropagation();
        const day = date || tasks.find(task => task.id === taskId)?.dueDate;
        const list = createEl("div", "daily-flow-free-records");
        for (const session of focusSessions) {
          if (core.pomodoroDate(session) !== day || (taskId && core.focusTaskId(session) !== taskId)) continue;
          list.appendChild(this.renderFocusRecord(session));
        }
        this.showFloatingPopup(list, badge);
      });
    }
  }

  renderMonth(main) {
    const shell = createEl("div", "daily-flow-month-shell");
    const weekdays = createEl("div", "daily-flow-month-weekdays");
    for (const day of this.weekdayLabels()) {
      weekdays.appendChild(createEl("div", "daily-flow-weekday", day));
    }
    shell.appendChild(weekdays);

    const viewport = createEl("div", "daily-flow-month-viewport");
    const grid = createEl("div", "daily-flow-month-grid");
    const { cells, initialWeekIndex } = this.getSlidingMonthCells(this.anchorDate);

    const selectedIndex = this.mobileAgendaDate ? cells.findIndex(cell => cell.date === this.mobileAgendaDate) : -1;
    const weekStart = selectedIndex - selectedIndex % 7;
    const visibleCells = selectedIndex < 0 ? cells : cells.slice(weekStart, weekStart + 14);
    if (selectedIndex >= 0) {
      grid.addClass("has-day-agenda");
      if (visibleCells.length > 7) grid.addClass("has-following-week");
      this.bindAgendaSwipe(viewport);
    }
    const makeDay = cell => {
      const day = createEl("section", "daily-flow-day-cell");
      day.dataset.date = cell.date;
      const date = core.parseLocalDate(cell.date);
      if ([0, 6].includes(date.getDay())) day.addClass("is-weekend");
      if (cell.date === this.mobileAgendaDate) day.addClass("is-selected-day");
      if (!cell.inMonth) {
        day.addClass("is-muted");
      }
      if (core.isToday(cell.date)) {
        day.addClass("is-today");
      }

      const dayTop = createEl("div", "daily-flow-day-top");
      const dateLine = createEl("div", "daily-flow-date-line");
      dateLine.dataset.pomodoroDate = cell.date;
      const dayLabel = !Platform.isMobile && date.getDate() === 1 && !core.isToday(cell.date)
        ? (date.getMonth() + 1) + "月1日" : String(date.getDate());
      const dayNumber = createEl("button", "daily-flow-day-number", dayLabel);
      const selectDay = () => {
        if (Platform.isMobile) {
          this.openMobileAgenda(cell.date);
        } else {
          this.openTaskModal({ dueDate: cell.date, anchor: day.getBoundingClientRect() });
        }
      };
      dayNumber.setAttribute("aria-label", cell.date);
      dayNumber.addEventListener("click", (event) => {
        event.stopPropagation();
        selectDay();
      });
      const lunar = core.formatLunarDay(cell.date);
      dateLine.appendChild(dayNumber);
      if (!Platform.isMobile && date.getDay() === 1) {
        dateLine.appendChild(createEl("span", "daily-flow-lunar", this.isoWeekNumber(date) + "周"));
      } else if (lunar || this.plugin.subscriptions?.holidays.size) {
        dateLine.appendChild(createEl("span", "daily-flow-lunar", lunar));
      }
      this.plugin.subscriptions?.decorate(dayNumber, cell.date, dateLine.querySelector(".daily-flow-lunar"));
      const add = createEl("button", "daily-flow-day-add", "＋");
      add.setAttribute("aria-label", "添加任务");
      add.addEventListener("click", (event) => {
        event.stopPropagation();
        this.openTaskModal({ dueDate: cell.date, anchor: day.getBoundingClientRect() });
      });
      dayTop.appendChild(dateLine);
      dayTop.appendChild(add);
      day.appendChild(dayTop);

      const entries = [...this.calendarRows(cell.date), ...(this.calendarFocus.get(cell.date) || []), ...this.subscribedEvents(cell.date)];
      const taskList = createEl("div", "daily-flow-day-task-list");
      const visibleCount = this.getVisibleMonthTaskCount();
      for (const [index, task] of entries.slice(0, visibleCount).entries()) {
        let row = taskList;
        const overflow = index === visibleCount - 1 && entries.length > visibleCount;
        if (overflow) {
          row = createEl("div", "daily-flow-day-overflow-row");
          taskList.appendChild(row);
        }
        if (task.habit) {
          row.appendChild(this.calendarHabitBar(task, "daily-flow-calendar-task"));
        } else if (task.calendar) {
          row.appendChild(this.subscriptionBar(task, "daily-flow-calendar-task"));
        } else if (task.session) {
          row.appendChild(this.focusBar(task));
        } else {
          const bar = createEl("button", "daily-flow-calendar-task", task.title);
          this.styleCalendarTask(bar, task);
          bar.addEventListener("click", (event) => {
            event.stopPropagation();
            this.openTaskDetail(task, day.getBoundingClientRect());
          });
          row.appendChild(bar);
        }
        if (overflow) {
          const more = createEl("button", "daily-flow-more-button", "+" + (entries.length - visibleCount));
          more.addEventListener("click", event => {
            event.stopPropagation();
            this.openMonthDayList(cell.date);
          });
          row.appendChild(more);
        }
      }
      day.appendChild(taskList);
      day.addEventListener("click", selectDay);
      return day;
    };
    for (const cell of visibleCells) {
      grid.appendChild(makeDay(cell));
      if (selectedIndex >= 0 && cell === visibleCells[6]) grid.appendChild(this.renderMobileAgenda());
    }
    viewport.appendChild(grid);
    shell.appendChild(viewport);
    main.appendChild(shell);

    if (selectedIndex < 0) {
      requestAnimationFrame(() => this.setupMonthViewport(viewport, initialWeekIndex, makeDay));
    }
  }

  openMobileAgenda(date) {
    this.mobileAgendaDate = date;
    this.closeMonthDayList();
    this.render();
  }

  bindAgendaSwipe(viewport) {
    let start;
    viewport.addEventListener("touchstart", event => {
      const list = event.target.closest(".daily-flow-agenda-list");
      start = event.touches.length === 1 && !(list?.scrollTop > 1) ? event.touches[0] : null;
    }, { passive: true });
    viewport.addEventListener("touchmove", event => {
      if (event.touches.length !== 1) start = null;
    }, { passive: true });
    viewport.addEventListener("touchcancel", () => { start = null; });
    viewport.addEventListener("touchend", event => {
      if (!start) return;
      const end = event.changedTouches[0];
      const down = end.clientY - start.clientY;
      const across = Math.abs(end.clientX - start.clientX);
      start = null;
      if (down >= 60 && down > across * 1.5) this.openMobileAgenda(null);
    }, { passive: true });
  }

  renderMobileAgenda() {
    const date = this.mobileAgendaDate;
    const card = createEl("section", "daily-flow-day-agenda");
    card.setAttribute("aria-label", this.formatCalendarLongDate(date));
    const collapse = createButton("", "收起日程，返回月视图", false);
    collapse.addClass("daily-flow-agenda-handle");
    collapse.appendChild(getIcon("chevron-down"));
    collapse.addEventListener("click", () => this.openMobileAgenda(null));
    card.appendChild(collapse);
    const list = createEl("div", "daily-flow-agenda-list");
    for (const entry of [...(this.calendarFocus.get(date) || [])].reverse()) {
      list.appendChild(entry.freeSessions ? this.focusBar(entry) : this.renderFocusRecord(entry.session));
    }
    for (const task of this.calendarRows(date)) {
      if (task.habit) {
        list.appendChild(this.calendarHabitBar(task, "daily-flow-month-day-list-item"));
        continue;
      }
      const row = createEl("div", "daily-flow-agenda-task");
      const check = this.renderTaskRowCheck(task);
      check.setAttribute("aria-label", `${task.completed ? "标为未完成" : "完成"}：${task.title}`);
      const title = createEl("button", "daily-flow-agenda-title", task.title);
      if (task.completed) title.addClass("is-completed");
      title.addEventListener("click", () => this.openTaskDetail(task));
      title.dataset.pomodoroTask = task.id;
      this.bindCalendarDrag(title, task);
      row.append(check, title);
      list.appendChild(row);
    }
    for (const entry of this.subscribedEvents?.(date) || []) list.appendChild(this.subscriptionBar(entry));
    if (!list.childElementCount) {
      const empty = createEl("div", "daily-flow-agenda-empty");
      empty.append(getIcon("calendar-days"), createEl("span", "", "这一天没有待办或专注记录"));
      list.appendChild(empty);
    }
    card.appendChild(list);
    return card;
  }

  bindWeekSwipe(viewport) {
    let start = null;
    viewport.addEventListener("touchstart", event => {
      start = event.touches.length === 1 && !event.target.closest(".daily-flow-week-resizer") ? event.touches[0] : null;
    }, { passive: true });
    viewport.addEventListener("touchcancel", () => { start = null; });
    viewport.addEventListener("touchmove", event => {
      if (!start || event.touches.length !== 1) { start = null; return; }
      const dx = Math.abs(event.touches[0].clientX - start.clientX);
      const dy = Math.abs(event.touches[0].clientY - start.clientY);
      if (dy > 8 && dy >= dx) start = null;
      if (dx > 8 && dx > dy * 1.25) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
      }
    }, { passive: false });
    viewport.addEventListener("touchend", event => {
      if (!start) return;
      const end = event.changedTouches[0];
      const dx = end.clientX - start.clientX;
      const dy = end.clientY - start.clientY;
      start = null;
      if (Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        if (event.cancelable) event.preventDefault();
        event.stopPropagation();
        this.moveCalendar(dx < 0 ? 1 : -1);
      }
    }, { passive: false });
  }

  renderWeekOverview(main) {
    const overview = createEl("div", "daily-flow-week-overview");
    const mini = createEl("div", "daily-flow-week-mini");
    const labels = createEl("div", "daily-flow-week-strip");
    for (const label of this.weekdayLabels()) labels.appendChild(createEl("span", "", label.slice(1)));
    mini.appendChild(labels);
    const month = this.mobileWeekMonth;
    const cells = core.getMonthGrid(month.getFullYear(), month.getMonth(), this.plugin.data.settings.weekStartsOn);
    const days = this.getVisibleWeekDays(this.anchorDate);
    for (let i = 0; i < cells.length; i += 7) {
      const row = createEl("button", "daily-flow-week-strip");
      const first = cells[i].date;
      row.setAttribute("aria-label", first + " 至 " + cells[i + 6].date);
      row.setAttribute("aria-pressed", String(first === days[0]));
      for (const cell of cells.slice(i, i + 7)) {
        const number = createEl("span", "", String(Number(cell.date.slice(8))));
        if (!cell.inMonth) number.addClass("is-muted");
        if (core.isToday(cell.date)) number.addClass("is-today");
        this.plugin.subscriptions?.decorate(number, cell.date);
        row.appendChild(number);
      }
      row.addEventListener("click", () => {
        if (first === days[0]) return;
        this.anchorDate = core.parseLocalDate(first);
        this.render();
      });
      mini.appendChild(row);
    }
    overview.appendChild(mini);
    for (const [index, date] of days.entries()) {
      const day = createEl("section", "daily-flow-week-overview-day");
      day.dataset.date = date;
      const label = createEl("div", "daily-flow-week-caption");
      label.dataset.pomodoroDate = date;
      if (core.isToday(date)) label.addClass("is-today");
      const note = index === 0 ? this.isoWeekNumber(core.addDays(this.anchorDate, 3)) + "周" : core.formatLunarDay(date);
      label.append(createEl("span", "", this.weekdayLabelForDate(date)), createEl("small", "", String(Number(date.slice(8)))), createEl("small", "daily-flow-week-note", note));
      this.plugin.subscriptions?.decorate(label.children[1], date, label.lastElementChild);
      day.appendChild(label);
      for (const task of this.calendarRows(date)) {
        if (task.habit) {
          day.appendChild(this.calendarHabitBar(task, "daily-flow-week-task"));
          continue;
        }
        const bar = createEl("button", "daily-flow-week-task");
        this.styleCalendarTask(bar, task);
        bar.addEventListener("click", event => {
          event.stopPropagation();
          this.openTaskDetail(task, bar.getBoundingClientRect());
        });
        day.appendChild(bar);
      }
      for (const entry of this.calendarFocus.get(date) || []) day.appendChild(this.focusBar(entry));
      day.addEventListener("click", () => this.openTaskModal({ dueDate: date, anchor: day.getBoundingClientRect() }));
      for (const entry of this.subscribedEvents?.(date) || []) day.appendChild(this.subscriptionBar(entry));
      overview.appendChild(day);
    }
    this.bindWeekSwipe(overview);
    main.appendChild(overview);
  }

  renderWeek(main) {
    const track = createEl("div", "daily-flow-week-track");
    const panel = createEl("div", "daily-flow-week-panel");
    const week = createEl("div", "daily-flow-week");
    const head = createEl("div", "daily-flow-week-head");
    const allDay = createEl("div", "daily-flow-week-all-day");
    const resizer = createEl("div", "daily-flow-week-resizer");
    const timeScroll = createEl("div", "daily-flow-week-time-scroll daily-flow-week-viewport");
    const timeGrid = createEl("div", "daily-flow-week-time-grid");
    const hours = createEl("div", "daily-flow-week-hours");
    const dayColumns = createEl("div", "daily-flow-week-days");
    if (Platform.isMobile) {
      this.bindWeekSwipe(track);
      head.dataset.week = this.isoWeekNumber(core.addDays(this.anchorDate, 3)) + "周";
    }
    if (this.weekAllDayHeight) {
      week.style.setProperty("--daily-flow-week-all-day-height", this.weekAllDayHeight + "px");
    }
    resizer.addEventListener("pointerdown", event => this.startWeekAllDayResize(event, week));
    for (let hour = 0; hour < 24; hour += 1) {
      hours.appendChild(createEl("div", "daily-flow-week-time-label", this.hourLabel(hour)));
    }

    const fillDays = (days, shift = 0) => {
      const names = document.createDocumentFragment();
      const dates = document.createDocumentFragment();
      const times = document.createDocumentFragment();
      for (const date of days) {
        const label = this.weekdayLabelForDate(date);
        names.appendChild(createEl("div", "daily-flow-week-day-name", Platform.isMobile ? label.slice(1) : label));
        const column = createEl("section", "daily-flow-week-column");
        column.dataset.date = date;
        if (core.isToday(date)) {
          column.addClass("is-today");
        }
        const title = createEl("button", "daily-flow-week-date");
        title.dataset.pomodoroDate = date;
        title.appendChild(createEl("span", "daily-flow-week-day-number", String(Number(date.slice(8, 10)))));
        const lunar = core.formatLunarDay(date);
        if (lunar || this.plugin.subscriptions?.holidays.size) {
          title.appendChild(createEl("span", "daily-flow-lunar", lunar));
        }
        this.plugin.subscriptions?.decorate(title.firstElementChild, date, title.querySelector(".daily-flow-lunar"));
        title.addEventListener("click", (event) => {
          event.stopPropagation();
          this.openTaskModal({ dueDate: date, anchor: column.getBoundingClientRect() });
        });
        column.appendChild(title);

        for (const task of this.calendarRows(date)) {
          if (task.schedule) continue;
          if (task.habit) {
            column.appendChild(this.calendarHabitBar(task, "daily-flow-week-task"));
            continue;
          }
          const taskButton = createEl("button", "daily-flow-week-task", task.title);
          this.styleCalendarTask(taskButton, task);
          taskButton.addEventListener("click", (event) => {
            event.stopPropagation();
            this.openTaskDetail(task, column.getBoundingClientRect());
          });
          column.appendChild(taskButton);
        }
        const free = this.calendarFocus.get(date)?.find(entry => entry.freeSessions);
        if (free) column.appendChild(this.focusBar(free));
        for (const entry of this.subscribedEvents(date)) {
          if (entry.start == null) column.appendChild(this.subscriptionBar(entry));
        }
        column.addEventListener("click", () => this.openTaskModal({ dueDate: date, anchor: column.getBoundingClientRect() }));
        dates.appendChild(column);

        const slots = createEl("div", "daily-flow-week-slots");
        for (let hour = 0; hour < 24; hour += 1) {
          const slot = createEl("button", "daily-flow-week-time-cell");
          slot.dataset.date = date;
          slot.dataset.time = clock(hour * 60);
          slot.setAttribute("aria-label", date + " " + clock(hour * 60));
          slot.addEventListener("click", () => this.openTaskModal({ dueDate: date, anchor: slot.getBoundingClientRect() }));
          slots.appendChild(slot);
        }
        const lane = createEl("div", "daily-flow-week-lane");
        lane.dataset.date = date;
        const timed = this.subscribedEvents(date).filter(item => item.start != null)
          .map(item => ({ ...item, end: item.end ?? item.start + 1 }));
        const entries = timedEntries(this.tasksForDate(date), [...(this.calendarFocus.get(date) || []), ...timed]);
        for (const entry of entries) {
          const { task, start, end, columns, column } = entry;
          const bar = task ? createEl("button", "daily-flow-week-task", task.title)
            : entry.calendar ? this.subscriptionBar(entry) : this.focusBar(entry);
          if (task) {
            this.styleCalendarTask(bar, task);
            bar.addEventListener("click", () => this.openTaskDetail(task, bar.getBoundingClientRect()));
          }
          bar.style.top = Math.min(start, 1420) / 1440 * 100 + "%";
          bar.style.height = Math.max(20, Math.min(1440, end) - start) / 1440 * 100 + "%";
          bar.style.left = column * 100 / columns + "%";
          bar.style.width = "calc(" + 100 / columns + "% - 2px)";
          lane.appendChild(bar);
        }
        slots.appendChild(lane);
        times.appendChild(slots);
      }
      if (shift) {
        this.fillCalendarPomodoros(dates);
        this.fillCalendarPomodoros(times);
      }
      shiftCalendarCells(head, names, shift);
      shiftCalendarCells(allDay, dates, shift);
      shiftCalendarCells(dayColumns, times, shift);
    };
    const starts = Platform.isMobile ? [this.anchorDate] : this.getSlidingWeekPanels(this.anchorDate);
    fillDays(starts.flatMap(anchorDate => this.getVisibleWeekDays(anchorDate)));
    timeGrid.append(hours, dayColumns);
    timeScroll.appendChild(timeGrid);
    week.append(head, allDay, resizer, timeScroll);
    panel.appendChild(week);
    track.appendChild(panel);
    main.appendChild(track);
    requestAnimationFrame(() => this.setupWeekViewport(timeScroll, head, allDay, fillDays));
  }

  weekdayLabels() {
    const labels = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
    return this.plugin.data.settings.weekStartsOn === "sunday"
      ? ["周日", ...labels.slice(0, 6)]
      : labels;
  }

  weekdayLabelForDate(dateString) {
    const date = core.parseLocalDate(dateString);
    const labels = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
    return date ? labels[date.getDay()] : "";
  }

  hourLabel(hour) {
    return clock(hour * 60);
  }

  isoWeekNumber(date) {
    const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const day = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    return Math.ceil((((target - yearStart) / 86400000) + 1) / 7);
  }

  startWeekAllDayResize(event, week) {
    event.preventDefault();
    const allDay = week.querySelector(".daily-flow-week-all-day");
    if (!allDay) {
      return;
    }
    const startY = event.clientY;
    const startHeight = allDay.getBoundingClientRect().height;
    const doc = week.ownerDocument;
    const move = (moveEvent) => {
      const next = Math.max(58, Math.min(week.clientHeight - 130, startHeight + moveEvent.clientY - startY));
      this.weekAllDayHeight = next;
      week.style.setProperty("--daily-flow-week-all-day-height", `${next}px`);
    };
    const up = () => {
      doc.removeEventListener("pointermove", move);
      doc.removeEventListener("pointerup", up);
    };
    doc.addEventListener("pointermove", move);
    doc.addEventListener("pointerup", up);
  }

  renderFocus(main) {
    if (this.pomodoroExpanded) {
      const expanded = createEl("section", "daily-flow-pomodoro-expanded");
      main.appendChild(expanded);
      this.renderPomodoroMonth(expanded, core.countPomodoros(this.plugin.data.focusSessions).byDate);
      return;
    }
    if (this.focusTrend?.expanded) {
      const expanded = createEl("section", "daily-flow-trend-expanded");
      main.appendChild(expanded);
      this.renderTrendPanel(expanded);
      return;
    }
    const focus = this.currentFocusSnapshot();

    const layout = createEl("div", "daily-flow-focus-layout");
    const timerPane = createEl("section", "daily-flow-focus-timer");
    timerPane.appendChild(this.renderFocusHeader());
    const taskBinding = createEl("label", "daily-flow-focus-task-binding");
    const bindingTitle = this.selectedFocusTaskId() ? this.selectedFocusTaskTitle() : "专注";
    taskBinding.append(createEl("span", "", bindingTitle), createTickTickIcon("chevron-right"));
    const taskPicker = createEl("select", "daily-flow-select daily-flow-focus-select");
    taskPicker.setAttribute("aria-label", "选择专注任务");
    const none = createEl("option", "", "自由专注");
    none.value = "";
    taskPicker.appendChild(none);
    if (focus.taskId && !this.plugin.data.tasks.some(task => task.id === focus.taskId && !task.completed)) {
      const current = createEl("option", "", focus.taskTitle);
      current.value = focus.taskId;
      current.selected = true;
      taskPicker.appendChild(current);
    }
    for (const task of this.plugin.data.tasks.filter((item) => !item.completed)) {
      const option = createEl("option", "", task.title);
      option.value = task.id;
      option.selected = this.selectedFocusTaskId() === task.id;
      taskPicker.appendChild(option);
    }
    taskPicker.addEventListener("change", async () => {
      if (focus.activeFocus) {
        const task = this.plugin.data.tasks.find(item => item.id === taskPicker.value && !item.completed);
        const id = taskPicker.value;
        taskPicker.value = focus.taskId || "";
        if (id && !task) return;
        try {
          await this.plugin.focusTimer.bindTask(task, focus.activeFocus, (title, duration) =>
            askFocusCredit(taskPicker.ownerDocument, title, duration, listener => this.plugin.focusTimer.subscribe(listener)));
        } catch (error) {
          new Notice("切换任务未保存，请重试。");
        }
        return;
      }
      this.focusTaskId = taskPicker.value || null;
      this.render();
    });
    taskBinding.appendChild(taskPicker);

    const ring = createEl("div", "daily-flow-focus-ring");
    const time = createEl("div", "daily-flow-focus-time");
    ring.appendChild(time);
    this.updateFocusClock(time);

    const controls = createEl("div", "daily-flow-focus-controls");
    const primary = createEl("button", "daily-flow-focus-start", focus.isRunning ? "暂停" : focus.isPaused ? "继续" : "开始");
    primary.addEventListener("click", () => {
      this.toggleFocus().catch(() => {});
    });
    controls.appendChild(primary);

    if (focus.activeFocus) {
      const end = createEl("button", "daily-flow-focus-end", "结束");
      end.addEventListener("click", () => {
        this.endFocus(false).catch(() => {});
      });
      controls.appendChild(end);
    }

    timerPane.appendChild(taskBinding);
    timerPane.appendChild(ring);
    timerPane.appendChild(controls);

    const history = createEl("aside", "daily-flow-focus-overview");
    const overview = core.focusOverview(this.plugin.data.focusSessions);
    history.appendChild(this.renderStatCards(overview));
    history.appendChild(this.renderFocusHistory(overview.byDate));

    if (Platform.isMobile && this.mobileFocusHistory) layout.addClass("is-history-open");
    layout.appendChild(timerPane);
    layout.appendChild(history);
    main.appendChild(layout);
  }

  renderFocusHeader() {
    const focus = this.currentFocusSnapshot();
    const header = createEl("header", "daily-flow-focus-header");
    header.appendChild(createEl("h2", "", "番茄专注"));

    const tabs = createEl("div", "daily-flow-focus-tabs");
    for (const [mode, label] of [["pomodoro", "番茄计时"], ["stopwatch", "正计时"]]) {
      const tab = createEl("button", "daily-flow-focus-tab", label);
      if (this.selectedFocusMode() === mode) {
        tab.addClass("is-active");
      }
      tab.addEventListener("click", () => {
        if (!focus.activeFocus && this.focusMode !== mode) {
          this.focusMode = mode;
          this.render();
        }
      });
      tabs.appendChild(tab);
    }
    header.appendChild(tabs);
    if (Platform.isMobile) {
      const history = createButton("", this.mobileFocusHistory ? "返回计时" : "专注概览", false);
      history.appendChild(getIcon(this.mobileFocusHistory ? "arrow-left" : "history"));
      history.addEventListener("click", () => {
        this.mobileFocusHistory = !this.mobileFocusHistory;
        this.render();
      });
      header.prepend(history);
      header.appendChild(this.mobileMenuButton("ellipsis", "专注操作", [
        ["添加任务", () => this.openTaskModal({ dueDate: core.formatLocalDate(new Date()) })],
        ["专注设置", () => {
          this.app.setting.open();
          this.app.setting.openTabById(this.plugin.manifest.id);
        }]
      ]));
      return header;
    }

    const actions = createEl("div", "daily-flow-focus-header-actions");
    const add = createEl("button", "daily-flow-focus-tool", "+");
    add.addEventListener("click", () => this.openTaskModal({ dueDate: core.formatLocalDate(new Date()) }));
    add.setAttribute("aria-label", "添加任务");
    actions.appendChild(add);
    for (const [icon, label] of [["volume-x", "声音"], ["ellipsis", "更多"]]) {
      const tool = createEl("button", "daily-flow-focus-tool");
      tool.disabled = true;
      tool.setAttribute("aria-label", label);
      tool.appendChild(getIcon(icon));
      actions.appendChild(tool);
    }
    header.appendChild(actions);
    return header;
  }

  renderStatCards({ todayCount, todayMinutes, weekCount, weekMinutes }) {
    const grid = createEl("div", "daily-flow-stats");
    const cards = [
      ["今日番茄", String(todayCount)],
      ["今日专注时长", `${todayMinutes} m`],
      ["近 7 天番茄", String(weekCount)],
      ["近 7 天专注时长", `${Math.floor(weekMinutes / 60)} h ${weekMinutes % 60} m`]
    ];
    for (const [label, value] of cards) {
      const card = createEl("div", "daily-flow-stat");
      card.appendChild(createEl("span", "", label));
      card.appendChild(createEl("strong", "", value));
      grid.appendChild(card);
    }
    return grid;
  }

  renderTrendPanel(section) {
    this.focusTrend ??= { unit: "day", day: { size: 7, offset: 0 }, week: { size: 8, offset: 0 } };
    const expanded = this.focusTrend.expanded;
    const toggle = this.focusExpandButton(section, "专注趋势", "daily-flow-trend-expand", expanded, () => {
      this.focusTrend.expanded = !expanded;
    });
    renderFocusTrend(section, this.plugin.data, this.focusTrend, createEl, toggle);
  }

  focusExpandButton(section, name, className, expanded, change) {
    const toggle = createButton("", (expanded ? "收起" : "展开") + name, false);
    toggle.addClass(className);
    toggle.setAttribute("aria-expanded", String(!!expanded));
    toggle.appendChild(getIcon(expanded ? "minimize-2" : "maximize-2"));
    toggle.addEventListener("click", () => {
      change();
      this.render();
      const button = this.containerEl.querySelector("." + className);
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest" });
    });
    if (expanded) {
      section.addEventListener("keydown", event => {
        if (event.key === "Escape") toggle.click();
      });
    }
    return toggle;
  }

  renderFocusHistory(byDate) {
    const section = createEl("section", "daily-flow-focus-history");
    const header = createEl("div", "daily-flow-focus-history-header");
    const panel = this.focusPanel || "month";
    for (const [id, label] of [["month", "番茄统计"], ["trend", "专注趋势"], ["records", "专注记录"]]) {
      const button = createEl("button", "daily-flow-history-toggle", label);
      button.setAttribute("aria-pressed", String(panel === id));
      button.addEventListener("click", () => {
        if (panel === id) return;
        this.focusPanel = id;
        const next = this.renderFocusHistory(byDate);
        section.replaceWith(next);
        next.querySelector('.daily-flow-history-toggle[aria-pressed="true"]').focus({ preventScroll: true });
      });
      header.appendChild(button);
    }
    section.appendChild(header);
    if (panel === "trend") {
      this.renderTrendPanel(section);
      return section;
    }
    if (panel === "month") {
      this.pomodoroMonth ??= new Date();
      this.renderPomodoroMonth(section, byDate);
      return section;
    }

    const sessions = [...this.plugin.data.focusSessions].reverse().slice(0, 12);
    const grouped = new Map();
    for (const session of sessions) {
      const key = core.formatLocalDate(new Date(session.startedAt));
      if (!grouped.has(key)) {
        grouped.set(key, []);
      }
      grouped.get(key).push(session);
    }

    if (sessions.length === 0) {
      section.appendChild(createEl("p", "daily-flow-empty", "暂无专注记录"));
      return section;
    }

    for (const [date, items] of grouped.entries()) {
      section.appendChild(createEl("div", "daily-flow-focus-history-date", this.formatFocusDate(date)));
      for (const session of items) {
        section.appendChild(this.renderFocusRecord(session));
      }
    }
    return section;
  }

  renderPomodoroMonth(section, byDate) {
    const expanded = this.pomodoroExpanded;
    const bar = createEl("div", "daily-flow-pomodoro-bar");
    if (expanded) bar.appendChild(createEl("h2", "", "番茄统计"));
    const label = createEl("strong");
    label.setAttribute("aria-live", "polite");
    bar.appendChild(label);
    const grid = createEl("div", "daily-flow-pomodoro-grid");
    const renderDays = () => {
      const year = this.pomodoroMonth.getFullYear();
      const month = this.pomodoroMonth.getMonth();
      label.textContent = `${year}年${month + 1}月`;
      grid.replaceChildren();
      grid.scrollTop = 0;
      const details = core.focusMonthDetails(this.plugin.data, year, month);
      const weekdays = this.weekdayLabels();
      for (const weekday of weekdays) {
        grid.appendChild(createEl("span", "daily-flow-pomodoro-weekday", weekday));
      }
      const cells = core.getMonthGrid(year, month, this.plugin.data.settings.weekStartsOn);
      for (const [index, { date, inMonth }] of cells.entries()) {
        const day = createEl("div");
        grid.appendChild(day);
        if (!inMonth) continue;
        day.addClass("daily-flow-pomodoro-day");
        const header = expanded ? createEl("div", "daily-flow-pomodoro-date") : day;
        if (expanded) day.appendChild(header);
        header.appendChild(createEl("span", "", String(Number(date.slice(8)))));
        if (expanded) {
          const weekday = weekdays[index % 7];
          header.appendChild(createEl("span", "daily-flow-pomodoro-label", "日 " + weekday));
        }
        if (core.isToday(date)) day.setAttribute("aria-current", "date");
        const count = byDate.get(date);
        if (count) {
          day.style.setProperty("--heat", `${Math.min(count, 6) * 6 + 6}%`);
          appendPomodoroCount(header, count);
        }
        const entries = details.get(date) || [];
        if (expanded) {
          this.appendPomodoroDetails(day, entries);
        } else if (!Platform.isMobile) {
          day.addEventListener("mouseenter", () => {
            if (this.popupAnchor === day) return;
            const popup = createEl("div", "daily-flow-pomodoro-preview");
            popup.appendChild(createEl("strong", "", (month + 1) + "月" + Number(date.slice(8)) + "日 · " + weekdays[index % 7]));
            this.appendPomodoroDetails(popup, entries);
            if (!entries.length) popup.appendChild(createEl("span", "daily-flow-empty", "当天暂无专注记录"));
            let timer;
            const leave = () => {
              clearTimeout(timer);
              timer = setTimeout(() => {
                if (!day.matches(":hover") && !popup.matches(":hover")) this.closeFloatingPopup?.();
              }, 150);
            };
            popup.addEventListener("mouseenter", () => clearTimeout(timer));
            popup.addEventListener("mouseleave", leave);
            day.addEventListener("mouseleave", leave);
            this.showFloatingPopup(popup, day, false, () => {
              clearTimeout(timer);
              day.removeEventListener("mouseleave", leave);
            });
          });
        }
      }
      if (expanded && !details.size) grid.appendChild(createEl("p", "daily-flow-empty", "本月暂无专注记录"));
    };
    for (const [step, name, icon] of [[-1, "上个月", "chevron-left"], [1, "下个月", "chevron-right"]]) {
      const button = createButton("", name, false);
      button.appendChild(getIcon(icon));
      button.addEventListener("click", () => {
        this.pomodoroMonth = new Date(this.pomodoroMonth.getFullYear(), this.pomodoroMonth.getMonth() + step, 1);
        renderDays();
      });
      bar.appendChild(button);
    }
    bar.appendChild(this.focusExpandButton(section, "番茄统计", "daily-flow-pomodoro-expand", expanded, () => {
      this.pomodoroExpanded = !expanded;
    }));
    renderDays();
    section.append(bar, grid);
  }

  appendPomodoroDetails(parent, entries) {
    for (const entry of entries) {
      const row = createEl("div", "daily-flow-pomodoro-entry");
      row.append(createEl("time", "", entry.time), createEl("span", "", entry.minutes + " 分钟"),
        createEl("div", "", entry.title));
      parent.appendChild(row);
    }
  }

  renderFocusRecord(session) {
    const row = createEl("div", "daily-flow-focus-record");
    const task = this.plugin.data.tasks.find((item) => item.id === session.taskId);
    const marker = createEl("span", "daily-flow-focus-record-marker");
    marker.appendChild(createTickTickIcon("target"));
    const body = createEl("div", "daily-flow-focus-record-body");
    body.appendChild(createEl("span", "", this.focusTimeRange(session)));
    if (session.allocations?.length) {
      const totals = new Map();
      for (const part of session.allocations) {
        const previous = totals.get(part.taskId);
        totals.set(part.taskId, { title: part.taskTitle, seconds: (previous?.seconds || 0) + part.seconds });
      }
      for (const { title, seconds } of totals.values()) {
        body.appendChild(createEl("strong", "", `${title} · ${formatSeconds(seconds)}`));
      }
    } else {
      body.appendChild(createEl("strong", "", task ? task.title : "自由专注"));
    }
    row.appendChild(marker);
    row.appendChild(body);
    row.appendChild(createEl("span", "daily-flow-focus-record-duration", `${session.actualMinutes}m`));
    return row;
  }

  openMobileQuickAdd(now = new Date()) {
    const dueDate = this.section === "calendar"
      ? this.mobileAgendaDate || core.formatLocalDate(core.addDays(now, 1))
      : core.formatLocalDate(now);
    this.openTaskModal({ dueDate });
  }

  fitMobileComposer(layer) {
    const viewport = layer.ownerDocument.defaultView.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const bottom = layer.parentElement.getBoundingClientRect().bottom;
      layer.style.bottom = Math.max(0, bottom - viewport.offsetTop - viewport.height) + "px";
    };
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    this.stopComposerViewport = () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      this.stopComposerViewport = null;
    };
    fit();
  }

  openTaskModal(task) {
    if (task.id) {
      this.openTaskDetail(task, task.anchor);
      return;
    }
    this.activeTaskComposer = {
      anchor: task.anchor,
      schedule: task.schedule,
      title: "",
      dueDate: task.dueDate || core.formatLocalDate(new Date()),
      note: "",
      subtasks: []
    };
    this.activeTaskDetailId = null;
    this.render();
  }

  renderTaskComposer(main) {
    if (!this.activeTaskComposer) {
      return;
    }

    const draft = this.activeTaskComposer;
    const layer = createEl("div", "daily-flow-detail-layer daily-flow-composer-layer");
    layer.addEventListener("click", async (event) => {
      if (event.target === layer) {
        if (Platform.isMobile && this.closeFloatingPopup) return this.closeFloatingPopup();
        await this.saveTaskComposer(false);
      }
    });

    const card = createEl("section", "daily-flow-modal-card");
    card.addEventListener("click", (event) => event.stopPropagation());

    const dateButton = createEl("button", "daily-flow-modal-date");
    const dateLabel = createEl("span");
    const updateDate = () => {
      const { dueDate, schedule } = draft;
      let label = formatChineseDate(dueDate);
      if (Platform.isMobile) {
        const date = core.parseLocalDate(dueDate);
        const diff = date ? core.daysBetween(new Date(), date) : null;
        if (date) {
          if (diff === 0) label = "今天";
          else if (diff === 1) label = "明天";
          else if (Math.abs(diff) < 7) label = date.toLocaleDateString("zh-CN", { weekday: "short" });
          else label = date.toLocaleDateString("zh-CN", { month: "long", day: "numeric" });
        }
        dateButton.setAttribute("aria-label", "设置日期和时间 · " + (dueDate || "无日期") + scheduleLabel(schedule));
        dateButton.classList.toggle("is-overdue", diff < 0);
      }
      dateLabel.textContent = label + scheduleLabel(schedule);
    };
    updateDate();
    dateButton.append(createTickTickIcon("calendar-days"), dateLabel);
    dateButton.type = "button";
    dateButton.addEventListener("click", () => this.renderDetailDatePicker(dateButton, draft.dueDate, (value, schedule) => {
      draft.schedule = schedule;
      draft.dueDate = value;
      updateDate();
    }, draft.schedule));
    if (!Platform.isMobile) {
      const header = createEl("div", "daily-flow-modal-header");
      header.append(dateButton, createTickTickIcon("flag"));
      card.appendChild(header);
    }

    const body = createEl("div", "daily-flow-modal-body");
    const titleRow = createEl("div", "daily-flow-modal-title-row");
    const title = createEl("input", "daily-flow-modal-title");
    title.type = "text";
    title.placeholder = "准备做什么？";
    title.setAttribute("aria-label", title.placeholder);
    title.value = draft.title;
    title.addEventListener("input", () => {
      draft.title = title.value;
    });
    title.addEventListener("keydown", async (event) => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter") {
        event.preventDefault();
        await this.saveTaskComposer(true);
      } else if (event.key === "Escape") {
        this.activeTaskComposer = null;
        this.render();
      }
    });

    titleRow.appendChild(title);
    body.appendChild(titleRow);
    const showDetails = () => {
      const checklistToggle = createTaskChecklistToggle();
      titleRow.appendChild(checklistToggle);
      body.appendChild(this.renderTaskMarkdownBody(draft, checklistToggle, changes => {
        Object.assign(draft, changes);
      }));
    };
    card.appendChild(body);

    const footer = createEl("div", "daily-flow-modal-actions");
    if (Platform.isMobile) {
      title.enterKeyHint = "done";
      card.setAttribute("role", "dialog");
      card.setAttribute("aria-label", "添加任务");
      const more = createButton("", "更多选项", false);
      more.appendChild(getIcon("ellipsis"));
      const expand = () => {
        draft.expanded = true;
        card.addClass("is-expanded");
        showDetails();
        more.remove();
      };
      const save = createButton("", "保存", false);
      save.addClass("daily-flow-mobile-save");
      save.appendChild(getIcon("arrow-up"));
      save.disabled = !title.value.trim();
      title.addEventListener("input", () => { save.disabled = !title.value.trim(); });
      save.addEventListener("click", () => this.saveTaskComposer(true));
      footer.append(dateButton, more, save);
      more.addEventListener("click", expand);
      if (draft.expanded) expand();
    } else {
      showDetails();
      footer.appendChild(createEl("span", "daily-flow-modal-list", "▣ 收集箱"));
    }
    card.appendChild(footer);
    layer.appendChild(card);
    main.appendChild(layer);
    if (Platform.isMobile) this.fitMobileComposer(layer);
    this.positionTaskPopover(layer, card, draft.anchor);
    title.focus({ preventScroll: Platform.isMobile });
  }

  positionTaskPopover(layer, card, anchor) {
    if (!anchor || Platform.isMobile) return;
    card.classList.add("is-anchored");
    const frame = layer.getBoundingClientRect();
    const right = anchor.right - frame.left + 8;
    const left = right + card.offsetWidth <= frame.width ? right : anchor.left - frame.left - card.offsetWidth - 8;
    card.style.setProperty("--anchor-left", `${Math.round(left)}px`);
    card.style.setProperty("--anchor-top", `${Math.round(anchor.top - frame.top)}px`);
  }

  async saveTaskComposer(requireTitle) {
    const draft = this.activeTaskComposer;
    if (!draft) {
      return;
    }
    const title = draft.title.trim();
    if (!title) {
      if (requireTitle) {
        new Notice("请输入待办事项标题。");
      } else {
        this.activeTaskComposer = null;
        this.render();
      }
      return;
    }
    if (draft.saving) return;
    draft.saving = true;
    try {
      await this.plugin.setDailyData(core.createTask(this.plugin.data, {
        title,
        dueDate: draft.dueDate || null,
        schedule: draft.schedule,
        note: draft.note,
        subtasks: draft.subtasks,
        checklistMode: draft.checklistMode
      }), draft.images);
    } catch (error) {
      draft.saving = false;
      new Notice("任务未保存，请重试。");
      return;
    }
    this.activeTaskComposer = null;
    this.render();
  }

  openTaskDetail(task, anchor) {
    this.detailAnchor = anchor;
    if (!task?.id) {
      return;
    }
    this.closeMonthDayList();
    this.activeTaskDetailId = task.id;
    if (!Platform.isMobile && this.section === "tasks") {
      this.pendingInlineTaskTitleFocusId = task.id;
    }
    this.render();
  }

  renderTaskDetail(container, presentation = "popover") {
    if (!this.activeTaskDetailId) {
      return;
    }
    const task = this.plugin.data.tasks.find((item) => item.id === this.activeTaskDetailId);
    if (!task) {
      this.activeTaskDetailId = null;
      return;
    }

    const layer = presentation === "popover" ? createEl("div", "daily-flow-detail-layer") : null;
    if (layer) {
      layer.addEventListener("click", (event) => {
        if (event.target === layer) {
          this.activeTaskDetailId = null;
          this.render();
        }
      });
    }

    const card = createEl("section", "daily-flow-detail-card");
    card.addClass(`is-${presentation}`);
    card.addEventListener("click", event => event.stopPropagation());

    const header = createEl("div", "daily-flow-detail-header");
    if (presentation === "panel") {
      const back = createButton("‹", "返回任务列表", false);
      back.classList.add("daily-flow-detail-back");
      back.addEventListener("click", () => {
        this.activeTaskDetailId = null;
        this.render();
      });
      header.appendChild(back);
    }
    if (task.kind === "note") {
      header.appendChild(createEl("span", "daily-flow-detail-note-dot", "i"));
    } else {
      const checkbox = createEl("input", "daily-flow-detail-check");
      checkbox.type = "checkbox";
      checkbox.checked = task.completed;
      checkbox.addEventListener("change", async () => {
        await this.plugin.setDailyData(core.completeTask(this.plugin.data, task.id, checkbox.checked));
        this.render();
      });
      header.appendChild(checkbox);
    }
    const date = createEl("button", "daily-flow-detail-date");
    date.appendChild(createTickTickIcon("calendar-days"));
    date.appendChild(createEl("span", "daily-flow-detail-date-text", this.taskDetailDateLabel(task) + scheduleLabel(task.schedule)));
    if (task.dueDate && task.dueDate < core.formatLocalDate(new Date()) && !task.completed) {
      date.addClass("is-overdue");
    }
    date.addEventListener("click", () => this.openTaskDatePicker(date, task.id));
    header.appendChild(date);
    header.appendChild(createEl("span", "daily-flow-detail-flag", "⚐"));
    card.appendChild(header);

    const titleRow = createEl("div", "daily-flow-detail-title-row");
    const title = createEl("input", "daily-flow-detail-title");
    title.type = "text";
    title.defaultValue = title.value = task.title;
    title.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        title.blur();
      } else if (event.key === "Escape") {
        title.value = title.defaultValue;
        title.blur();
      }
    });
    title.addEventListener("blur", async () => {
      const nextTitle = title.value.trim();
      if (nextTitle && nextTitle !== title.defaultValue) {
        try {
          await this.plugin.setDailyData(core.updateTask(this.plugin.data, task.id, { title: nextTitle }));
          title.defaultValue = nextTitle;
          const inline = this.containerEl.querySelector(".daily-flow-task-row.is-selected .daily-flow-task-title-input");
          if (inline && this.activeTaskDetailId === task.id && inline !== inline.ownerDocument.activeElement) {
            inline.value = nextTitle;
          }
        } catch (error) {
          new Notice(error.message || "Could not save task.");
        }
      }
    });
    const checklistToggle = createTaskChecklistToggle();
    titleRow.append(title, checklistToggle);
    card.appendChild(titleRow);

    const content = createEl("div", "daily-flow-detail-content");
    content.appendChild(this.renderTaskMarkdownBody(task, checklistToggle, (changes, images) => {
      void this.saveTaskDetailContent(task.id, changes, images);
    }));

    const attachments = task.attachments.map(attachment => {
      if (!attachment.path.startsWith(ATTACHMENTS)) return attachment;
      const file = this.app.vault.getAbstractFileByPath(attachment.path);
      return file ? { ...attachment, file, path: this.app.vault.getResourcePath(file) } : attachment;
    });
    content.appendChild(renderAttachments(attachments, (frame, image, attachment) => {
      this.bindImageMenu(frame, image, attachment, async () => {
        const current = this.plugin.data.tasks.find(item => item.id === task.id);
        if (!current) return;
        const remaining = current.attachments.filter(item => item.id !== attachment.id);
        await this.plugin.setDailyData(core.updateTask(this.plugin.data, task.id, { attachments: remaining }));
        if (this.activeTaskDetailId === task.id) this.render();
      });
    }));
    card.appendChild(content);

    const footer = createEl("div", "daily-flow-detail-footer");
    footer.appendChild(createEl("span", "daily-flow-detail-list", "▣ 收集箱"));
    const tools = createEl("div", "daily-flow-detail-tools");
    tools.appendChild(createEl("button", "daily-flow-detail-tool", "A"));
    tools.appendChild(createEl("button", "daily-flow-detail-tool", "▣"));
    const more = createEl("button", "daily-flow-detail-tool daily-flow-detail-more", "…");
    more.setAttribute("aria-label", "更多操作");
    more.addEventListener("click", () => this.showFloatingPopup(this.renderDetailMenu(task), more, true));
    tools.appendChild(more);
    footer.appendChild(tools);
    card.appendChild(footer);

    if (layer) {
      layer.appendChild(card);
      container.appendChild(layer);
      this.positionTaskPopover(layer, card, this.detailAnchor);
    } else {
      container.appendChild(card);
    }
  }

  async saveTaskDetailContent(taskId, changes, images) {
    const task = this.plugin.data.tasks.find(item => item.id === taskId);
    if (!task) return;
    try {
      const next = core.updateTask(this.plugin.data, taskId, changes);
      if (Object.keys(changes).length === 1 && typeof changes.note === "string" && !images?.size) {
        await this.plugin.persist(next, images, taskId);
      } else {
        await this.plugin.setDailyData(next, images);
      }
      const row = this.containerEl.querySelector(`.daily-flow-task-row[data-task-id="${CSS.escape(taskId)}"]`);
      const check = row?.querySelector(".daily-flow-check");
      const updatedTask = this.plugin.data.tasks.find(item => item.id === taskId);
      if (check && updatedTask && !updatedTask.completed &&
        check.classList.contains("daily-flow-task-content-check") !== this.hasTaskChildContent(updatedTask)) {
        check.replaceWith(this.renderTaskRowCheck(updatedTask));
      }
    } catch {
      new Notice("待办内容未保存，请重试。");
    }
  }

  renderTaskMarkdownBody(task, toggle, onChange) {
    const wrapper = createEl("div", "daily-flow-detail-md-wrapper daily-flow-task-content-editor");
    const body = createEl("div", "daily-flow-detail-md-body");
    const checklist = renderComposerChecklist(task.subtasks, subtasks => onChange({ subtasks }),
      () => setMode(false, { subtasks: [] }));
    wrapper.append(body, checklist);
    if (task.id) body.addEventListener("focusout", () => this.plugin.flushNote?.());

    const hint = new Compartment();
    let checklistMode = task.checklistMode ?? task.subtasks.length > 0;
    const modeHint = () => placeholder(checklistMode ? "描述" : "输入内容或使用 / 快速插入");
    const images = task.id ? new Map() : (task.images ??= new Map());
    const editor = createDailyFlowMarkdownEditor(body, task.note, {
      images,
      vault: this.app.vault,
      bindImage: (frame, image, attachment, remove) => this.bindImageMenu(frame, image, attachment, remove),
      hint: hint.of(modeHint()),
      onChange: (note) => onChange({ note }, images),
      onSlashTrigger: (view) => {
        this.renderCodeMirrorSlashMenu(wrapper, view, this.plugin.data.settings.slashCommands);
      }
    });
    this.activeMarkdownEditor = editor;

    const showMode = () => {
      wrapper.classList.toggle("is-checklist", checklistMode);
      checklist.hidden = !checklistMode;
      toggle.setAttribute("aria-expanded", String(checklistMode));
      const label = checklistMode ? "切换到正文" : "切换到检查事项";
      toggle.setAttribute("aria-label", label);
      toggle.title = label;
    };
    showMode();
    const setMode = (enabled, changes = {}) => {
      checklistMode = enabled;
      showMode();
      editor.dispatch({ effects: hint.reconfigure(modeHint()) });
      onChange({ ...changes, checklistMode });
      if (checklistMode) {
        checklist.querySelector("textarea").focus();
      } else {
        editor.focus();
      }
    };
    toggle.addEventListener("click", () => setMode(!checklistMode));

    return wrapper;
  }

  renderCodeMirrorSlashMenu(wrapper, view, commands) {
    this.clearSlashCommandMenu(wrapper);
    const trigger = getCodeMirrorSlashTrigger(view);
    if (!trigger) {
      return;
    }
    const query = trigger.query.toLowerCase();
    const options = getEditorSlashCommands(commands)
      .filter((command) => command.label.toLowerCase().includes(query))
      .slice(0, 8);
    if (!options.length) {
      return;
    }

    const menu = createEl("div", "daily-flow-slash-menu");
    for (const command of options) {
      const item = createEl("button", "daily-flow-slash-item");
      item.type = "button";
      item.appendChild(createEl("span", "daily-flow-slash-label", command.label));
      item.appendChild(createEl("code", "daily-flow-slash-snippet", command.insertText.replace(/\n/g, "\\n")));
      item.addEventListener("mousedown", (event) => event.preventDefault());
      item.addEventListener("click", () => {
        view.dispatch({
          changes: { from: trigger.start, to: trigger.end, insert: command.insertText },
          selection: { anchor: trigger.start + command.insertText.length }
        });
        view.focus();
        this.clearSlashCommandMenu(wrapper);
      });
      menu.appendChild(item);
    }
    this.showFloatingPopup(menu, () => view.coordsAtPos(trigger.end), false, () => { this.slashWrapper = null; });
    this.slashWrapper = wrapper;
  }

  clearSlashCommandMenu(wrapper) {
    if (this.slashWrapper === wrapper) this.closeFloatingPopup?.();
  }

  renderDetailMenu(task) {
    const menu = createEl("div", "daily-flow-detail-menu");
    const items = [
      ["archive-x", "放弃", null],
      ["tag", "标签", null],
      ["paperclip", "上传附件", () => this.uploadAttachment(task)],
      ["target", "开始专注", () => this.startFocusForTask(task.id), true],
      ["activity", "任务动态", null],
      ["layout-template", "保存为模板", null],
      ["copy", "创建副本", null],
      ["link", "复制链接", null],
      ["sticky-note", "打开便签", null],
      ["printer", "打印", null],
      ["trash", "删除", async () => {
        await this.plugin.setDailyData(core.deleteTask(this.plugin.data, task.id));
        this.activeTaskDetailId = null;
        this.render();
      }]
    ];

    for (const [icon, label, action, hasArrow] of items) {
      const item = createEl("button", "daily-flow-detail-menu-item");
      if (!action) {
        item.addClass("is-placeholder");
        item.disabled = true;
      }
      const glyph = getIcon(icon);
      if (glyph) item.appendChild(glyph);
      item.appendChild(createEl("span", "", label));
      if (hasArrow) {
        item.appendChild(createEl("span", "daily-flow-detail-menu-arrow", "›"));
      }
      if (action) {
        item.addEventListener("click", () => {
          this.closeFloatingPopup?.();
          return action();
        });
      }
      menu.appendChild(item);
    }
    return menu;
  }

  async uploadAttachment(task) {
    const input = createEl("input");
    input.type = "file";
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) {
        return;
      }
      try {
        const id = "attachment-" + crypto.randomUUID();
        const path = await this.plugin.store.saveAttachment(file.name, await file.arrayBuffer());
        const attachment = { id, name: file.name, path, mime: file.type };
        const latest = this.plugin.data.tasks.find(item => item.id === task.id);
        if (!latest) throw Error("待办已删除。");
        await this.plugin.setDailyData(core.updateTask(this.plugin.data, task.id, {
          attachments: [...latest.attachments, attachment]
        }));
        this.render();
      } catch (error) {
        new Notice("附件保存失败。" + error.message);
      }
    });
    input.click();
  }

  bindImageMenu(frame, image, attachment, remove) {
    const key = "daily-flow-small-image-" + attachment.id;
    frame.classList.toggle("is-small", this.app.loadLocalStorage(key) === true);
    const more = createEl("button", "daily-flow-attachment-more", "•••");
    more.type = "button";
    more.setAttribute("aria-label", "图片操作");
    more.setAttribute("aria-expanded", "false");
    frame.appendChild(more);
    image.addEventListener("click", () => {
      if (image.naturalWidth) this.openImagePreview({ name: attachment.name, path: image.src });
    });
    const open = event => {
      event.stopPropagation();
      event.preventDefault();
      const small = frame.classList.contains("is-small");
      const menu = createEl("div", "daily-flow-image-menu");
      const read = async () => {
        if (attachment.file) {
          const bytes = await this.app.vault.readBinary(attachment.file);
          return new Blob([bytes], { type: imageMime(attachment.name) });
        }
        if (!image.src) throw Error("请等待图片同步完成。");
        const response = await fetch(image.src);
        if (!response.ok) throw Error("图片读取失败，请检查附件是否已同步。");
        return response.blob();
      };
      const actions = [
        ["复制", () => copyTaskImage(read)],
        [small ? "大图显示" : "小图显示", () => {
          frame.classList.toggle("is-small", !small);
          this.app.saveLocalStorage(key, !small);
          this.activeMarkdownEditor?.requestMeasure();
        }],
        ["另存为", async () => saveTaskImage(attachment.name, await read())],
        ["删除", remove]
      ];
      for (const [label, action] of actions) {
        const item = createEl("button", "", label);
        item.addEventListener("click", async () => {
          this.closeFloatingPopup?.();
          try { await action(); }
          catch (error) { new Notice("图片" + label + "失败。" + error.message); }
        });
        menu.appendChild(item);
      }
      const { clientX, clientY } = event;
      const anchor = event.type === "contextmenu" ? { left: clientX, top: clientY, bottom: clientY } : more;
      this.showFloatingPopup(menu, anchor, anchor === more, () => more.setAttribute("aria-expanded", "false"));
      more.setAttribute("aria-expanded", String(menu.isConnected));
    };
    more.addEventListener("click", open);
    frame.addEventListener("contextmenu", open);
  }

  openImagePreview(attachment) {
    const source = getAttachmentSource(attachment);
    if (!source) {
      return;
    }
    this.activeImagePreview = attachment;
    this.imagePreviewScale = 1;
    this.imagePreviewOffset = { x: 0, y: 0 };
    this.render();
  }

  closeImagePreview() {
    this.activeImagePreview = null;
    this.imagePreviewScale = 1;
    this.imagePreviewOffset = { x: 0, y: 0 };
    this.render();
  }

  setImagePreviewScale(scale) {
    this.imagePreviewScale = Math.min(3, Math.max(0.5, Math.round(scale * 100) / 100));
    this.render();
  }

  setImagePreviewOffset(offset, stage) {
    this.imagePreviewOffset = {
      x: Math.round(offset.x),
      y: Math.round(offset.y)
    };
    if (stage) {
      stage.style.setProperty("--daily-flow-image-x", `${this.imagePreviewOffset.x}px`);
      stage.style.setProperty("--daily-flow-image-y", `${this.imagePreviewOffset.y}px`);
    }
  }

  bindImagePreviewPan(stage) {
    stage.addEventListener("mousedown", (event) => {
      if (event.button !== 0) {
        return;
      }
      event.preventDefault();
      const startX = event.clientX;
      const startY = event.clientY;
      const startOffset = { ...this.imagePreviewOffset };
      stage.addClass("is-panning");

      const onMove = (moveEvent) => {
        moveEvent.preventDefault();
        this.setImagePreviewOffset({
          x: startOffset.x + moveEvent.clientX - startX,
          y: startOffset.y + moveEvent.clientY - startY
        }, stage);
      };
      const onUp = () => {
        document.removeEventListener("mousemove", onMove);
        document.removeEventListener("mouseup", onUp);
        stage.removeClass("is-panning");
      };
      document.addEventListener("mousemove", onMove);
      document.addEventListener("mouseup", onUp);
    });
  }

  renderImagePreview(container) {
    if (!this.activeImagePreview) {
      return;
    }
    const source = getAttachmentSource(this.activeImagePreview);
    if (!source) {
      return;
    }

    const layer = createEl("div", "daily-flow-image-preview-layer");
    layer.addEventListener("click", (event) => {
      if (event.target === layer) {
        this.closeImagePreview();
      }
    });

    const card = createEl("div", "daily-flow-image-preview-card");
    card.addEventListener("click", (event) => event.stopPropagation());
    const toolbar = createEl("div", "daily-flow-image-preview-toolbar");
    const close = createEl("button", "daily-flow-image-preview-close", "×");
    close.setAttribute("aria-label", "Close image preview");
    close.addEventListener("click", () => this.closeImagePreview());
    toolbar.appendChild(close);
    toolbar.appendChild(createEl("span", "daily-flow-image-preview-title", this.activeImagePreview.name || "Image"));
    const controls = createEl("div", "daily-flow-image-preview-controls");
    const zoomOut = createEl("button", "daily-flow-image-preview-control", "−");
    zoomOut.setAttribute("aria-label", "Zoom out");
    zoomOut.addEventListener("click", () => this.setImagePreviewScale(this.imagePreviewScale - 0.25));
    const reset = createEl("button", "daily-flow-image-preview-control", `${Math.round(this.imagePreviewScale * 100)}%`);
    reset.setAttribute("aria-label", "Reset zoom");
    reset.addEventListener("click", () => this.setImagePreviewScale(1));
    const zoomIn = createEl("button", "daily-flow-image-preview-control", "+");
    zoomIn.setAttribute("aria-label", "Zoom in");
    zoomIn.addEventListener("click", () => this.setImagePreviewScale(this.imagePreviewScale + 0.25));
    controls.appendChild(zoomOut);
    controls.appendChild(reset);
    controls.appendChild(zoomIn);
    toolbar.appendChild(controls);
    card.appendChild(toolbar);

    const stage = createEl("div", "daily-flow-image-preview-stage");
    stage.addEventListener("wheel", (event) => {
      event.preventDefault();
      this.setImagePreviewScale(this.imagePreviewScale + (event.deltaY < 0 ? 0.1 : -0.1));
    }, { passive: false });
    stage.style.setProperty("--daily-flow-image-scale", String(this.imagePreviewScale));
    stage.style.setProperty("--daily-flow-image-x", `${this.imagePreviewOffset.x}px`);
    stage.style.setProperty("--daily-flow-image-y", `${this.imagePreviewOffset.y}px`);
    this.bindImagePreviewPan(stage);
    const image = createEl("img", "daily-flow-image-preview-image");
    image.src = source;
    image.alt = this.activeImagePreview.name || "Image preview";
    stage.appendChild(image);
    card.appendChild(stage);
    layer.appendChild(card);
    container.appendChild(layer);
  }

  async startFocusForTask(taskId) {
    const task = this.plugin.data.tasks.find(item => item.id === taskId);
    if (!task) return;
    const timer = this.plugin.focusTimer;
    const { activeFocus } = timer.snapshot();
    try {
      if (activeFocus) {
        if (activeFocus.taskId !== task.id) {
          await timer.bindTask(task, activeFocus, (title, duration) =>
            askFocusCredit(this.containerEl.ownerDocument, title, duration, listener => timer.subscribe(listener)));
        }
      } else {
        await timer.start({ mode: "pomodoro", taskId, taskTitle: task.title });
        this.focusMode = "pomodoro";
        this.focusTaskId = taskId;
        new Notice(`已开始番茄计时 · ${task.title}`);
      }
    } catch {
      new Notice("专注计时未更新，请重试。");
    }
  }

  renderDetailDatePicker(anchor, dueDate, onSelect, schedule) {
    let start = schedule?.start || "";
    let end = schedule?.end || "";
    let saving = Promise.resolve();
    let refreshCalendar = false;
    const picker = createEl("div", "daily-flow-detail-date-picker");
    picker.setAttribute("aria-label", "选择日期和时间");
    let month = core.parseLocalDate(dueDate) || new Date();
    const select = (date, keepOpen = false) => {
      if (date && end && (!start || end <= start)) {
        new Notice("请先设定开始时间，结束时间须晚于开始时间。");
        return;
      }
      const timing = date && start ? { ...schedule, start, end,
        zone: schedule?.zone || Intl.DateTimeFormat().resolvedOptions().timeZone } : null;
      refreshCalendar = keepOpen && this.section === "calendar" && !this.activeTaskDetailId && !this.activeTaskComposer;
      if (!keepOpen) this.closeFloatingPopup?.();
      saving = saving.then(() => onSelect(date, timing, keepOpen)).catch(() => {
        new Notice("日期和时间未保存，请重试。");
      });
    };
    const draw = () => {
      picker.replaceChildren();
      const header = createEl("div", "daily-flow-date-picker-header");
      header.appendChild(createEl("strong", "", `${month.getFullYear()}年${month.getMonth() + 1}月`));
      const controls = createEl("div", "daily-flow-date-picker-controls");
      for (const [step, label, icon] of [[-1, "上个月", "chevron-left"], [1, "下个月", "chevron-right"]]) {
        const button = createEl("button", "daily-flow-date-picker-nav");
        button.appendChild(getIcon(icon));
        button.setAttribute("aria-label", label);
        button.addEventListener("click", () => {
          month = new Date(month.getFullYear(), month.getMonth() + step, 1);
          draw();
          picker.querySelector(`[aria-label="${label}"]`)?.focus();
        });
        controls.appendChild(button);
      }
      header.appendChild(controls);
      const grid = createEl("div", "daily-flow-date-picker-grid");
      for (const label of this.weekdayLabels()) {
        grid.appendChild(createEl("span", "daily-flow-date-picker-weekday", label.slice(-1)));
      }
      const shortcuts = createEl("div", "daily-flow-date-shortcuts");
      const today = new Date();
      const nextMonth = new Date(today.getFullYear(), today.getMonth() + 2, 0);
      nextMonth.setDate(Math.min(today.getDate(), nextMonth.getDate()));
      for (const [label, icon, value] of [
        ["今天", "sun", today], ["明天", "sunrise", core.addDays(today, 1)],
        ["下周（7天后）", "calendar", core.addDays(today, 7)], ["下个月今天", "moon", nextMonth]
      ]) {
        const date = core.formatLocalDate(value);
        const button = createEl("button", "daily-flow-date-shortcut");
        button.type = "button";
        button.setAttribute("aria-label", label);
        button.title = `${label} · ${date}`;
        button.appendChild(getIcon(icon));
        if (icon === "calendar") button.appendChild(createEl("span", "", "+7"));
        button.addEventListener("click", () => select(date));
        shortcuts.appendChild(button);
      }
      for (const cell of core.getMonthGrid(month.getFullYear(), month.getMonth(), this.plugin.data.settings.weekStartsOn)) {
        const day = createEl("button", "daily-flow-date-picker-day", String(Number(cell.date.slice(8))));
        day.setAttribute("aria-label", cell.date);
        this.plugin.subscriptions?.decorate(day, cell.date);
        day.setAttribute("aria-pressed", String(cell.date === dueDate));
        day.classList.toggle("is-muted", !cell.inMonth);
        day.classList.toggle("is-selected", cell.date === dueDate);
        if (core.isToday(cell.date)) day.setAttribute("aria-current", "date");
        day.addEventListener("click", () => select(cell.date));
        grid.appendChild(day);
      }
      const actions = createEl("div", "daily-flow-date-picker-actions");
      const clear = createEl("button", "daily-flow-date-picker-clear", "清除日期");
      clear.addEventListener("click", () => select(null));
      actions.appendChild(clear);
      const times = createEl("div", "daily-flow-date-times");
      for (const [label, value, change] of [
        ["开始", start, value => { start = value; }], ["结束", end, value => { end = value; }]
      ]) {
        const field = createEl("div", "daily-flow-date-time", label);
        field.appendChild(timeField(label + "时间", value, {
          getIcon, mobile: Platform.isMobile,
          initial: () => {
            if (label !== "结束" || !start) return;
            const [hour, minute] = start.split(":").map(Number);
            return clock(Math.min(1439, hour * 60 + minute + 30));
          },
          onChange: time => {
            change(time);
            if (dueDate || start) select(dueDate || core.formatLocalDate(new Date()), Boolean(dueDate));
          }
        }));
        times.appendChild(field);
      }
      picker.append(shortcuts, header, grid, times, actions);
    };
    draw();
    this.showFloatingPopup(picker, anchor, anchor.classList?.contains("daily-flow-quick-date"), () => {
      if (!refreshCalendar) return;
      const main = this.containerEl.querySelector(".daily-flow-main.is-calendar");
      saving.then(() => {
        if (main?.isConnected && !this.closeFloatingPopup) this.render();
      });
    });
  }

  taskDetailDateLabel(task) {
    if (!task.dueDate) {
      return "无日期";
    }
    const due = core.parseLocalDate(task.dueDate);
    const today = new Date();
    const todayDate = core.formatLocalDate(today);
    if (due && task.dueDate < todayDate && !task.completed) {
      const todayStart = core.parseLocalDate(todayDate);
      const overdueDays = todayStart ? Math.max(1, Math.round((todayStart.getTime() - due.getTime()) / 86400000)) : 1;
      return `${chineseMonthDay(due, today)}, 延期${overdueDays}天`;
    }
    return formatChineseDate(task.dueDate);
  }

  defaultDueDateForFilter() {
    if (this.taskFilter === "today" || this.taskFilter === "next7") {
      return core.formatLocalDate(new Date());
    }
    return null;
  }

  tasksForDate(date) {
    return this.plugin.data.tasks
      .filter((task) => task.dueDate === date)
      .sort((a, b) => Number(a.completed) - Number(b.completed) || a.createdAt.localeCompare(b.createdAt));
  }

  focusBar(entry) {
    const bar = createEl("button", "daily-flow-calendar-focus");
    bar.addClass(entry.completed ? "is-completed" : "is-todo");
    const free = entry.freeSessions;
    if (free) bar.addClass("is-free-summary");
    const time = free ? "× " + free.length : clock(entry.start);
    bar.title = free ? entry.title + " " + time
      : entry.title + " · " + this.focusTimeRange(entry.session) + " · " + entry.session.actualMinutes + " 分钟";
    bar.setAttribute("aria-label", "专注 · " + bar.title);
    bar.addEventListener("click", event => {
      event.stopPropagation();
      if (Platform.isMobile && this.calendarMode === "month" && bar.closest(".daily-flow-day-cell")) {
        this.openMobileAgenda(core.formatLocalDate(new Date(entry.session.startedAt)));
        return;
      }
      if (free) {
        const list = createEl("div", "daily-flow-free-records");
        for (const session of free) list.appendChild(this.renderFocusRecord(session));
        this.showFloatingPopup(list, bar);
      } else {
        this.showFloatingPopup(this.renderFocusRecord(entry.session), bar);
      }
    });
    bar.append(getIcon("timer"), createEl("span", "daily-flow-bar-title", entry.title), createEl(free ? "span" : "time", "daily-flow-focus-value", time));
    return bar;
  }

  bindCalendarDrag(button, task) {
    bindTaskDrag(button, task.title, (hit, y) => {
      const cell = hit.closest(".daily-flow-day-cell, .daily-flow-week-overview-day, .daily-flow-week-column, .daily-flow-week-time-cell, .daily-flow-week-lane");
      if (!cell || !this.containerEl.contains(cell)) return;
      const dueDate = cell.dataset.date;
      const grid = cell.closest(".daily-flow-week-time-grid");
      let schedule = task.schedule;
      let element = cell;
      if (grid) {
        const rect = grid.getBoundingClientRect();
        const minute = Math.min(1425, Math.round((y - rect.top) * 96 / rect.height) * 15);
        schedule = scheduleAt(task.schedule, minute);
        element = grid.querySelectorAll(".daily-flow-week-time-cell[data-date='" + dueDate + "']")[Math.floor(minute / 60)];
        if (!element) return;
        if (!schedule) return { element, invalid: true, hint: "时段跨天，请选择更早的时间" };
      } else if (cell.classList.contains("daily-flow-week-column")) {
        schedule = null;
      }
      const hint = dueDate + (schedule ? scheduleLabel(schedule) : " 全天");
      return { element, dueDate, schedule, hint };
    }, async ({ invalid, dueDate, schedule }) => {
      if (invalid) return new Notice("时段跨天，请选择更早的时间。");
      if (task.dueDate === dueDate && scheduleLabel(task.schedule) === scheduleLabel(schedule)) return;
      this.closeMonthDayList();
      try { await this.setTaskDueDate(task, dueDate, schedule); }
      catch { new Notice("未能保存日历改动，请重试。"); }
    });
  }

  styleCalendarTask(button, task) {
    button.dataset.pomodoroTask = task.id;
    button.title = task.title + scheduleLabel(task.schedule);
    button.replaceChildren(createEl("span", "daily-flow-bar-title", task.title));
    if (task.schedule) button.appendChild(createEl("time", "", task.schedule.start));
    this.bindCalendarDrag(button, task);
    if (task.completed) {
      button.addClass("is-completed");
    } else {
      button.addClass("is-todo");
    }
  }

  moveCalendar(direction) {
    if (this.calendarMode === "month") {
      const month = this.visibleCalendarMonth();
      month.setDate(1);
      month.setMonth(month.getMonth() + direction);
      this.anchorDate = core.startOfWeek(month, this.plugin.data.settings.weekStartsOn);
    } else {
      this.anchorDate = core.addDays(this.anchorDate, direction * 7);
      if (Platform.isMobile) this.mobileWeekMonth = core.addDays(this.anchorDate, 3);
    }
    this.mobileAgendaDate = null;
    this.closeMonthDayList();
    this.render();
  }

  resetCalendarViewport(mode = this.calendarMode) {
    this.mobileAgendaDate = null;
    this.clearCalendarSnapTimer("month");
    this.clearCalendarSnapTimer("week");
    this.closeMonthDayList();
    if (mode === "month") {
      const first = new Date();
      first.setDate(1);
      this.anchorDate = core.startOfWeek(first, this.plugin.data.settings.weekStartsOn);
    } else {
      this.anchorDate = core.startOfWeek(new Date(), this.plugin.data.settings.weekStartsOn);
      if (Platform.isMobile) this.mobileWeekMonth = new Date();
    }
  }

  clearCalendarSnapTimer(mode) {
    if (this.calendarSnapTimers[mode]) {
      clearTimeout(this.calendarSnapTimers[mode]);
      this.calendarSnapTimers[mode] = null;
    }
  }

  getSlidingWeekPanels(anchorDate) {
    return [core.addDays(anchorDate, -7), anchorDate, core.addDays(anchorDate, 7)];
  }

  getVisibleWeekDays(anchorDate) {
    return Array.from({ length: 7 }, (_, index) => core.formatLocalDate(core.addDays(anchorDate, index)));
  }

  getSlidingMonthCells(anchorDate) {
    const initialWeekIndex = 6;
    const start = core.startOfWeek(core.addDays(anchorDate, -initialWeekIndex * 7), this.plugin.data.settings.weekStartsOn);
    const activeMonth = core.addDays(anchorDate, 14).getMonth();
    const cells = [];
    for (let index = 0; index < 18 * 7; index += 1) {
      const date = core.addDays(start, index);
      cells.push({
        date: core.formatLocalDate(date),
        inMonth: date.getMonth() === activeMonth
      });
    }
    return { cells, initialWeekIndex };
  }

  setupWeekViewport(timeScroll, head, allDay, fillDays) {
    if (!timeScroll.isConnected) return;
    if (this.weekScrollTop == null) timeScroll.scrollTop = 8 * 64;
    else timeScroll.scrollTop = this.weekScrollTop;
    const week = timeScroll.parentElement;
    const align = () => {
      week.style.setProperty("--week-scrollbar", (timeScroll.offsetWidth - timeScroll.clientWidth) + "px");
    };
    if (Platform.isMobile) {
      align();
      return;
    }

    let start = core.addDays(this.anchorDate, -7);
    let width = 0;
    let lastLeft = -1;
    const scroll = () => {
      if (!width || !timeScroll.isConnected || lastLeft === timeScroll.scrollLeft) return;
      let left = timeScroll.scrollLeft;
      // Recycle a whole week so the retained columns keep their exact pixel positions.
      const shift = left < width * 0.35 ? -7 : left > width * 1.65 ? 7 : 0;
      if (shift) {
        start = core.addDays(start, shift);
        const incoming = shift < 0 ? start : core.addDays(start, 14);
        fillDays(this.getVisibleWeekDays(incoming), shift);
        left -= Math.sign(shift) * width;
        timeScroll.scrollLeft = left;
      }
      lastLeft = timeScroll.scrollLeft;
      head.scrollLeft = allDay.scrollLeft = lastLeft;
      const index = Math.round(lastLeft * 7 / width);
      const date = core.addDays(start, index);
      if (date.getTime() !== this.anchorDate.getTime()) {
        this.anchorDate = date;
        week.closest("main").querySelector(".daily-flow-header h2").textContent = this.calendarHeading(date);
      }
      this.snapCalendar(timeScroll, "week", index * width / 7);
    };
    const resize = () => {
      if (!timeScroll.isConnected) return;
      align();
      const nextWidth = head.clientWidth;
      if (nextWidth === width || !nextWidth) return;
      const index = core.daysBetween(start, this.anchorDate);
      width = nextWidth;
      timeScroll.scrollLeft = index * width / 7;
      lastLeft = -1;
      scroll();
    };
    resize();
    this.weekResizeObserver = new ResizeObserver(resize);
    this.weekResizeObserver.observe(timeScroll);
    timeScroll.addEventListener("scroll", scroll, { passive: true });
    // Horizontal trackpad input over the fixed rows should move the same timeline.
    const forwardWheel = event => {
      if (event.ctrlKey) return;
      const delta = event.deltaX || (event.shiftKey ? event.deltaY : 0);
      if (!delta || (!event.shiftKey && Math.abs(delta) < Math.abs(event.deltaY))) return;
      event.preventDefault();
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? width : 1;
      timeScroll.scrollLeft += delta * unit;
    };
    for (const row of [head, allDay]) row.addEventListener("wheel", forwardWheel, { passive: false });
  }

  snapCalendar(viewport, mode, target) {
    this.clearCalendarSnapTimer(mode);
    const axis = mode === "week" ? "left" : "top";
    const position = mode === "week" ? viewport.scrollLeft : viewport.scrollTop;
    if (Math.abs(target - position) < 1) return;
    this.calendarSnapTimers[mode] = setTimeout(() => {
      if (viewport.isConnected) viewport.scrollTo({ [axis]: target, behavior: "smooth" });
    }, 160);
  }

  setupMonthViewport(viewport, initialWeekIndex, makeDay) {
    if (!viewport.isConnected) {
      return;
    }
    const month = this.visibleCalendarMonth();
    const weeks = core.getMonthGrid(month.getFullYear(), month.getMonth(), this.plugin.data.settings.weekStartsOn).length / 7;
    const rowHeight = Math.max(Platform.isMobile ? 82 : 100, Math.floor(viewport.clientHeight / weeks));
    const visibleTaskCount = Platform.isMobile
      ? Math.max(1, Math.floor((rowHeight - 42) / 17))
      : Math.max(2, Math.floor((rowHeight - 34) / 22));
    if (this.monthRowHeight !== rowHeight || this.monthVisibleTaskCount !== visibleTaskCount) {
      this.monthRowHeight = rowHeight;
      this.monthVisibleTaskCount = visibleTaskCount;
      this.render();
      return;
    }
    viewport.style.setProperty("--daily-flow-month-row-height", `${rowHeight}px`);
    viewport.scrollTop = rowHeight * initialWeekIndex;
    viewport.previousElementSibling.style.width = (viewport.clientWidth + 1) + "px";
    const height = viewport.clientHeight;
    this.monthResizeObserver = new ResizeObserver(() => {
      if (!viewport.isConnected) return;
      viewport.previousElementSibling.style.width = (viewport.clientWidth + 1) + "px";
      if (!this.activeTaskComposer && !this.activeTaskDetailId && height !== viewport.clientHeight) this.render();
    });
    this.monthResizeObserver.observe(viewport);
    const grid = viewport.firstElementChild;
    let start = core.parseLocalDate(grid.firstElementChild.dataset.date);
    let previousIndex = initialWeekIndex;
    viewport.addEventListener("scroll", () => {
      if (!viewport.isConnected) return;
      let top = viewport.scrollTop;
      const row = top / rowHeight;
      const shift = row < initialWeekIndex - 3 ? -4 : row > initialWeekIndex + 3 ? 4 : 0;
      if (shift) {
        const incoming = document.createDocumentFragment();
        const first = core.addDays(start, shift < 0 ? shift * 7 : grid.childElementCount);
        for (let i = 0; i < Math.abs(shift) * 7; i++) {
          incoming.appendChild(makeDay({ date: core.formatLocalDate(core.addDays(first, i)), inMonth: true }));
        }
        this.fillCalendarPomodoros(incoming);
        shiftCalendarCells(grid, incoming, shift * 7);
        start = core.addDays(start, shift * 7);
        top -= shift * rowHeight;
        viewport.scrollTop = top;
      }
      const index = Math.round(top / rowHeight);
      if (shift || previousIndex !== index) {
        previousIndex = index;
        this.anchorDate = core.addDays(start, index * 7);
        const middle = this.visibleCalendarMonth();
        viewport.closest("main").querySelector(".daily-flow-header h2").textContent = this.calendarHeading(middle);
        const monthKey = core.formatLocalDate(middle).slice(0, 7);
        for (const day of grid.children) {
          day.classList.toggle("is-muted", !day.dataset.date.startsWith(monthKey));
        }
      }
      this.snapCalendar(viewport, "month", index * rowHeight);
    }, { passive: true });
  }

  openMonthDayList(date) {
    if (Platform.isMobile) return this.openMobileAgenda(date);
    this.activeMonthDayListDate = date;
    this.activeTaskDetailId = null;
    this.render();
  }

  closeMonthDayList() {
    this.activeMonthDayListDate = null;
  }

  renderMonthDayList(main) {
    if (!this.activeMonthDayListDate) {
      return;
    }
    const layer = createEl("div", "daily-flow-month-day-list-layer");
    layer.addEventListener("click", (event) => {
      if (event.target === layer) {
        this.closeMonthDayList();
        this.render();
      }
    });

    const card = createEl("section", "daily-flow-month-day-list-card");
    card.addEventListener("click", (event) => event.stopPropagation());
    card.appendChild(createEl("h3", "daily-flow-month-day-list-title", this.formatCalendarLongDate(this.activeMonthDayListDate)));

    const list = createEl("div", "daily-flow-month-day-list");
    for (const task of this.calendarRows(this.activeMonthDayListDate)) {
      if (task.habit) {
        list.appendChild(this.calendarHabitBar(task, "daily-flow-month-day-list-item"));
        continue;
      }
      const item = createEl("button", "daily-flow-month-day-list-item", task.title);
      this.styleCalendarTask(item, task);
      item.addEventListener("click", () => this.openTaskDetail(task, item.getBoundingClientRect()));
      list.appendChild(item);
    }
    for (const entry of this.calendarFocus.get(this.activeMonthDayListDate) || []) {
      list.appendChild(this.focusBar(entry));
    }
    for (const entry of this.subscribedEvents(this.activeMonthDayListDate)) {
      list.appendChild(this.subscriptionBar(entry, "daily-flow-month-day-list-item"));
    }
    card.appendChild(list);
    layer.appendChild(card);
    main.appendChild(layer);
    requestAnimationFrame(() => this.positionMonthDayListCard(main, card));
  }

  positionMonthDayListCard(main, card) {
    const source = main.querySelector(`.daily-flow-day-cell[data-date="${this.activeMonthDayListDate}"]`);
    if (!source) {
      return;
    }
    const mainRect = main.getBoundingClientRect();
    const sourceRect = source.getBoundingClientRect();
    const cardWidth = card.offsetWidth;
    const maxLeft = Math.max(8, main.clientWidth - cardWidth - 8);
    const left = Math.min(maxLeft, Math.max(8, sourceRect.left - mainRect.left + 10));
    const top = Math.max(6, Math.min(sourceRect.top - mainRect.top + 4, main.clientHeight - card.offsetHeight - 6));
    card.style.left = `${Math.round(left)}px`;
    card.style.top = `${Math.round(top)}px`;
  }

  formatCalendarLongDate(dateString) {
    const date = core.parseLocalDate(dateString);
    if (!date) {
      return dateString;
    }
    return `${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`;
  }

  getVisibleMonthTaskCount() {
    return this.monthVisibleTaskCount || 6;
  }

  async startFocus() {
    await this.plugin.focusTimer.start({
      mode: this.selectedFocusMode(),
      taskId: this.selectedFocusTaskId(),
      taskTitle: this.selectedFocusTaskTitle()
    });
    this.render();
  }

  async toggleFocus() {
    const focus = this.currentFocusSnapshot();
    if (!focus.activeFocus) {
      await this.startFocus();
      return;
    }
    if (focus.isRunning) {
      await this.plugin.focusTimer.pause();
    } else if (focus.isPaused) {
      await this.plugin.focusTimer.resume();
    }
    this.render();
  }

  async endFocus(completed) {
    const focus = this.currentFocusSnapshot();
    if (!focus.activeFocus) {
      this.render();
      return;
    }
    await this.plugin.focusTimer.end(completed);
    this.render();
  }

  formatSeconds(seconds) {
    return formatSeconds(seconds);
  }

  updateFocusClock(time) {
    const focus = this.currentFocusSnapshot();
    const seconds = !focus.activeFocus && this.selectedFocusMode() === "stopwatch" ? 0 : focus.displaySeconds;
    time.textContent = this.formatSeconds(seconds);
    const progress = focus.activeFocus?.mode === "pomodoro" ? 1 - seconds / focus.activeFocus.plannedSeconds : 0;
    time.parentElement.style.setProperty("--progress", `${Math.max(0, Math.min(1, progress))}turn`);
  }

  currentFocusSnapshot(now = new Date()) {
    const focus = this.plugin.focusTimer.snapshot(now);
    if (focus.activeFocus) {
      this.focusMode = focus.activeFocus.mode;
      this.focusTaskId = focus.activeFocus.taskId?.startsWith("habit:") ? null : focus.activeFocus.taskId;
    }
    return focus;
  }

  selectedFocusMode() {
    const activeFocus = this.plugin.focusTimer.snapshot().activeFocus;
    return activeFocus ? activeFocus.mode : this.focusMode;
  }

  selectedFocusTaskId() {
    const activeFocus = this.plugin.focusTimer.snapshot().activeFocus;
    return activeFocus ? activeFocus.taskId : this.focusTaskId;
  }

  selectedFocusTaskTitle() {
    const activeFocus = this.plugin.focusTimer.snapshot().activeFocus;
    if (activeFocus) {
      return activeFocus.taskTitle;
    }
    const task = this.plugin.data.tasks.find((item) => item.id === this.focusTaskId);
    return task?.title || "自由专注";
  }

  formatFocusDate(value) {
    const date = core.parseLocalDate(value);
    if (!date) {
      return value;
    }
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  focusTimeRange(session) {
    const started = new Date(session.startedAt);
    const ended = new Date(session.endedAt);
    if (Number.isNaN(started.getTime()) || Number.isNaN(ended.getTime())) {
      return formatDateTime(session.startedAt);
    }
    const prefix = (date) => `${date.getHours() < 12 ? "上午" : "下午"} ${String(date.getHours() % 12 || 12)}:${String(date.getMinutes()).padStart(2, "0")}`;
    return `${prefix(started)} - ${prefix(ended)}`;
  }
}

function dragHandle(label) {
  const handle = createEl("span", "daily-flow-drag-handle");
  handle.title = label;
  handle.appendChild(getIcon("grip-vertical"));
  return handle;
}

function rowDestination(row, hit, y) {
  const target = hit.closest(row.classList.contains("daily-flow-task-row") ? ".daily-flow-task-row" : ".daily-flow-composer-check-row");
  if (!target || target === row || target.classList.contains("daily-flow-new-task-row")) return;
  const bounds = target.getBoundingClientRect();
  return { element: target, side: y < bounds.top + bounds.height / 2 ? "before" : "after" };
}

function renderComposerChecklist(items, onChange, onEmpty) {
  const list = createEl("div", "daily-flow-modal-subtasks");
  const rows = items.map(item => ({ ...item }));
  if (!rows.length) rows.push({ title: "", completed: false });
  const update = () => {
    const subtasks = rows.filter(item => item.title.trim()).map(item => {
      item.id ||= crypto.randomUUID();
      return { ...item };
    });
    onChange(subtasks);
  };
  function addRow(item, before = null) {
    const row = createEl("div", "daily-flow-composer-check-row");
    const check = createEl("input");
    check.type = "checkbox";
    check.checked = item.completed;
    check.setAttribute("aria-label", "完成检查事项");
    check.addEventListener("change", () => { item.completed = check.checked; update(); });
    const handle = dragHandle("拖动检查事项");
    const wrap = createEl("div", "daily-flow-check-text");
    const field = createEl("textarea");
    field.rows = 1;
    field.value = wrap.dataset.value = item.title;
    wrap.appendChild(field);
    bindTaskDrag(handle, item.title || "检查事项", (hit, y) => {
      if (list.contains(hit)) return rowDestination(row, hit, y);
    }, ({ element, side }) => {
      list.insertBefore(row, side === "after" ? element.nextSibling : element);
      rows.splice(rows.indexOf(item), 1);
      rows.splice(Array.from(list.children).indexOf(row), 0, item);
      update();
    });
    field.placeholder = "换行即可添加检查事项";
    field.setAttribute("aria-label", "检查事项");
    const saveField = () => { item.title = wrap.dataset.value = field.value; update(); };
    field.addEventListener("input", event => {
      wrap.dataset.value = field.value;
      if (!event.isComposing) saveField();
    });
    field.addEventListener("compositionend", saveField);
    function insertLines(lines) {
      const start = field.selectionStart;
      const tail = field.value.slice(field.selectionEnd);
      field.value = wrap.dataset.value = item.title = field.value.slice(0, start) + lines[0];
      let last = field;
      let index = rows.indexOf(item) + 1;
      const next = row.nextSibling;
      for (const title of lines.slice(1)) {
        const entry = { title, completed: false };
        rows.splice(index++, 0, entry);
        last = addRow(entry, next);
      }
      const caret = last.value.length;
      last.value += tail;
      rows[index - 1].title = last.parentElement.dataset.value = last.value;
      update();
      last.focus();
      last.setSelectionRange(caret, caret);
    }
    field.addEventListener("keydown", event => {
      if (event.isComposing || event.keyCode === 229) return;
      if (event.key === "Enter") {
        event.preventDefault();
        insertLines(["", ""]);
      } else if (event.key === "Backspace" && !field.value) {
        event.preventDefault();
        const neighbor = row.previousElementSibling || row.nextElementSibling;
        rows.splice(rows.indexOf(item), 1);
        row.remove();
        if (neighbor) {
          update();
          neighbor.querySelector("textarea").focus();
        } else {
          onEmpty();
          const blank = { title: "", completed: false };
          rows.push(blank);
          addRow(blank);
        }
      }
    });
    field.addEventListener("paste", event => {
      const lines = event.clipboardData.getData("text/plain").split(/\r?\n/);
      if (lines.length > 1) {
        event.preventDefault();
        insertLines(lines);
      }
    });
    row.append(handle, check, wrap);
    list.insertBefore(row, before);
    return field;
  }
  rows.forEach(item => addRow(item));
  return list;
}

function createTaskChecklistToggle() {
  const toggle = createEl("button", "daily-flow-modal-checklist-toggle");
  toggle.type = "button";
  toggle.appendChild(createTickTickIcon("task-content"));
  return toggle;
}

const TICKTICK_ICONS = {
  "check-square": '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"></rect><path d="m8 12 2.6 2.6L16.5 9"></path></svg>',
  "calendar-days": '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M8 3v4M16 3v4M4 10h16M8 14h2M12 14h2M16 14h2M8 17h2M12 17h2"></path></svg>',
  target: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><circle cx="12" cy="12" r="3"></circle></svg>',
  "calendar-day": '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M8 3v4M16 3v4M4 10h16"></path><path d="M10 15h4"></path></svg>',
  "calendar-week": '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M8 3v4M16 3v4M4 10h16"></path><path d="M8 15h8"></path></svg>',
  inbox: '<svg viewBox="0 0 24 24"><path d="M5 11 8 5h8l3 6v6a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2z"></path><path d="M5 12h4l1.5 2h3L15 12h4"></path></svg>',
  "check-circle": '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"></circle><path d="m8.5 12 2.2 2.2 4.8-5"></path></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M8 7l1-3h6l1 3M7 7l1 13h8l1-13"></path></svg>',
  sun: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v3M12 19v3M4.9 4.9 7 7M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"></path></svg>',
  sunrise: '<svg viewBox="0 0 24 24"><path d="M4 18h16M7 15a5 5 0 0 1 10 0M12 3v7M8 7l4-4 4 4"></path></svg>',
  "calendar-plus": '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M8 3v4M16 3v4M4 10h16M12 13v4M10 15h4"></path><path d="M7.5 15.5h1.8M8.4 14.6v1.8"></path></svg>',
  "calendar-x": '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="15" rx="3"></rect><path d="M8 3v4M16 3v4M4 10h16M10 14l4 4M14 14l-4 4"></path></svg>',
  flag: '<svg viewBox="0 0 24 24"><path d="M6 20V5h10l-1.5 4L16 13H6"></path></svg>',
  subtask: '<svg viewBox="0 0 24 24"><path d="M5 7h6M5 12h10M5 17h14"></path><path d="M17 6v4M15 8h4"></path></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="m8 14-3 5 5-3 7-7 2-4-4 2z"></path></svg>',
  "archive-x": '<svg viewBox="0 0 24 24"><path d="M4 7h16v13H4zM4 4h16v3H4zM9 12l6 6M15 12l-6 6"></path></svg>',
  "move-right": '<svg viewBox="0 0 24 24"><path d="M4 7h10M4 12h14M4 17h10M16 9l3 3-3 3"></path></svg>',
  tag: '<svg viewBox="0 0 24 24"><path d="M4 12V5h7l9 9-7 7z"></path><circle cx="8" cy="9" r="1"></circle></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="11" height="11" rx="2"></rect><path d="M5 15V6a1 1 0 0 1 1-1h9"></path></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M9.5 14.5 14.5 9.5"></path><path d="M8 11a4 4 0 0 1 0-6l1-1a4 4 0 0 1 6 6l-1 1"></path><path d="M10 13l-1 1a4 4 0 0 0 6 6l1-1a4 4 0 0 0 0-6"></path></svg>',
  "sticky-note": '<svg viewBox="0 0 24 24"><path d="M6 4h12v11l-5 5H6z"></path><path d="M13 20v-5h5"></path></svg>',
  "file-text": '<svg viewBox="0 0 24 24"><path d="M7 3h7l4 4v14H7z"></path><path d="M14 3v5h5M9 12h6M9 16h6"></path></svg>',
  "task-content": '<svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="3"></rect><path d="M7.5 8h1M11 8h5.5M7.5 12h1M11 12h5.5M7.5 16h1M11 16h5.5"></path></svg>',
  "chevron-down": '<svg viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"></path></svg>',
  "chevron-right": '<svg viewBox="0 0 24 24"><path d="m9 6 6 6-6 6"></path></svg>'
};

function createTickTickIcon(name) {
  const icon = createEl("span", "daily-flow-ticktick-icon");
  icon.innerHTML = TICKTICK_ICONS[name] || "";
  return icon;
}

function imageMime(name) {
  const ext = name.split(".").pop().toLowerCase();
  return "image/" + (ext === "jpg" ? "jpeg" : ext);
}

function copyTaskImage(read) {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw Error("当前环境不支持复制图片，请使用另存为。");
  }
  // Pass the promise during the click so the clipboard keeps its user gesture.
  const png = read().then(async source => {
    if (source.type === "image/png") return source;
    const bitmap = await createImageBitmap(source);
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d").drawImage(bitmap, 0, 0);
    bitmap.close();
    return new Promise((resolve, reject) => canvas.toBlob(result =>
      result ? resolve(result) : reject(Error("无法转换图片格式。")), "image/png"));
  });
  return navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
}

async function saveTaskImage(name, blob) {
  const filename = name.split(/[\\/]/).pop();
  const dialog = Platform.isDesktopApp && (window.electron || window.require?.("electron"))?.remote?.dialog;
  if (dialog?.showSaveDialog) {
    const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: filename });
    if (!canceled && filePath) {
      await window.require("fs").promises.writeFile(filePath, new Uint8Array(await blob.arrayBuffer()));
    }
    return;
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

function renderAttachments(attachments, bindImage) {
  const section = createEl("div", "daily-flow-attachments");
  if (!Array.isArray(attachments) || attachments.length === 0) {
    section.addClass("is-empty");
    return section;
  }

  for (const attachment of attachments) {
    if (isImageAttachment(attachment)) {
      const preview = createEl("div", "daily-flow-attachment-preview");
      const image = createEl("img", "daily-flow-attachment-image");
      image.src = getAttachmentSource(attachment);
      image.alt = attachment.name;
      image.loading = "lazy";
      preview.appendChild(image);
      bindImage(preview, image, attachment);
      section.appendChild(preview);
    } else {
      section.appendChild(createEl("span", "daily-flow-attachment", `⌘ ${attachment.name}`));
    }
  }
  return section;
}

function isImageAttachment(attachment) {
  const source = getAttachmentSource(attachment);
  const mime = typeof attachment?.mime === "string" ? attachment.mime : "";
  const name = typeof attachment?.name === "string" ? attachment.name : "";
  return Boolean(source && isLikelyImageAttachment(name || source, mime || source));
}

function getAttachmentSource(attachment) {
  const dataUrl = typeof attachment?.dataUrl === "string" ? attachment.dataUrl.trim() : "";
  if (dataUrl) {
    return dataUrl;
  }
  const path = typeof attachment?.path === "string" ? attachment.path.trim() : "";
  if (!path) {
    return "";
  }
  if (/^(?:app|blob|data|file|https?):/i.test(path)) {
    return path;
  }
  if (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) {
    return `file://${encodeURI(path)}`;
  }
  return "";
}

function isLikelyImageAttachment(name, mime = "") {
  if (typeof mime === "string" && mime.toLowerCase().startsWith("image/")) {
    return true;
  }
  const value = typeof name === "string" ? name : "";
  const extension = value.split("?")[0].split("#")[0].split(".").pop()?.toLowerCase();
  return Boolean(extension && IMAGE_ATTACHMENT_EXTENSIONS.has(extension));
}

function clampTaskNavPaneWidth(width) {
  return Math.min(TASK_NAV_PANE_MAX_WIDTH, Math.max(TASK_NAV_PANE_MIN_WIDTH, Math.round(Number(width) || 320)));
}

function clampTaskListPaneWidth(width) {
  return Math.min(TASK_LIST_PANE_MAX_WIDTH, Math.max(TASK_LIST_PANE_MIN_WIDTH, Math.round(Number(width) || 540)));
}

function createDailyFlowMarkdownEditor(parent, markdownText, options) {
  return new EditorView({
    parent,
    state: EditorState.create({
      doc: markdownText || "",
      extensions: [
        history(),
        markdown(),
        options.hint,
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ "aria-label": "待办正文" }),
        keymap.of([indentWithTab, ...defaultKeymap, ...historyKeymap]),
        dailyFlowListFolding(),
        dailyFlowMarkdownPreview(),
        inlineImages(options),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            options.onChange(update.state.doc.toString());
          }
          if (update.docChanged || update.selectionSet) {
            options.onSlashTrigger(update.view);
          }
        }),
        EditorView.domEventHandlers({
          paste: (event, view) => pasteTaskImages(event, view, options.images),
          blur() {
            options.onSlashTrigger(null);
          }
        })
      ]
    })
  });
}

function pasteTaskImages(event, view, images) {
  const clipboard = event.clipboardData;
  if (!clipboard) return false;
  const files = clipboard.files?.length ? Array.from(clipboard.files)
    : Array.from(clipboard.items || [], item => item.getAsFile());
  const pictures = files.filter(file => file?.type.startsWith("image/"));
  if (!pictures.length) return false;
  event.preventDefault();
  event.stopPropagation();
  const embeds = [];
  for (const file of pictures) {
    const ext = file.type.slice(6).toLowerCase();
    if (!IMAGE_ATTACHMENT_EXTENSIONS.has(ext)) {
      new Notice("不支持该图片格式，请复制 PNG 或 JPEG 图片。");
      continue;
    }
    const path = ATTACHMENTS + core.formatLocalDate(new Date()) + " 图片-" + crypto.randomUUID() + "." + ext;
    images.set(path, file);
    embeds.push(`![[${path}]]`);
  }
  if (!embeds.length) return true;
  const { from, to } = view.state.selection.main;
  const prefix = from === view.state.doc.lineAt(from).from ? "" : "\n";
  const insert = prefix + embeds.join("\n") + "\n";
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length },
    userEvent: "input.paste", scrollIntoView: true });
  return true;
}

class InlineImage extends WidgetType {
  constructor(path, options) {
    super();
    this.path = path;
    this.options = options;
  }

  eq(other) { return other.path === this.path; }

  toDOM(view) {
    const image = createEl("img", "daily-flow-inline-image");
    image.alt = "图片尚未同步或无法读取";
    image.addEventListener("load", () => view.requestMeasure());
    const { vault, images, bindImage } = this.options;
    const file = vault.getAbstractFileByPath(this.path);
    if (file) image.src = vault.getResourcePath(file);
    else if (images.has(this.path)) {
      const reader = new FileReader();
      reader.onload = () => { image.src = reader.result; };
      reader.readAsDataURL(images.get(this.path));
    }
    const frame = createEl("span", "daily-flow-inline-frame");
    frame.appendChild(image);
    bindImage(frame, image, { id: this.path, name: this.path.split("/").pop(), file }, () => {
      if (!frame.isConnected) return;
      const from = view.posAtDOM(frame);
      const embed = `![[${this.path}]]`;
      const to = from + embed.length;
      const doc = view.state.doc;
      if (doc.sliceString(from, to) !== embed) throw Error("图片位置已变化，请重新选择。");
      const line = doc.lineAt(from);
      const end = line.text === embed && to < doc.length ? to + 1 : to;
      view.dispatch({ changes: { from, to: end }, selection: { anchor: from }, userEvent: "delete" });
      view.focus();
    });
    return frame;
  }
}

function inlineImages(options) {
  const field = StateField.define({
    create: decorate,
    update(value, transaction) {
      return transaction.docChanged ? decorate(transaction.state) : value;
    },
    provide: field => [
      EditorView.decorations.from(field),
      EditorView.atomicRanges.of(view => view.state.field(field))
    ]
  });
  function decorate(state) {
    const ranges = [];
    const pattern = /!\[\[(DailyFlow\/Attachments\/[^\[\]\/\\\r\n]+)\]\]/g;
    for (const match of state.doc.toString().matchAll(pattern)) {
      if (!isLikelyImageAttachment(match[1])) continue;
      const widget = new InlineImage(match[1], options);
      ranges.push(Decoration.replace({ widget }).range(match.index, match.index + match[0].length));
    }
    return Decoration.set(ranges);
  }
  return field;
}

function dailyFlowMarkdownPreview() {
  return ViewPlugin.fromClass(class {
    constructor(view) {
      this.decorations = buildDailyFlowMarkdownDecorations(view);
    }

    update(update) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildDailyFlowMarkdownDecorations(update.view);
      }
    }
  }, {
    decorations: (plugin) => plugin.decorations
  });
}

const toggleListFoldEffect = StateEffect.define();

const listFoldState = StateField.define({
  create(state) {
    return createListFoldState(state, new Set());
  },
  update(value, transaction) {
    const collapsed = new Set();
    for (const position of value.collapsed) {
      collapsed.add(transaction.changes.mapPos(position));
    }
    for (const effect of transaction.effects) {
      if (!effect.is(toggleListFoldEffect)) {
        continue;
      }
      if (collapsed.has(effect.value)) {
        collapsed.delete(effect.value);
      } else {
        collapsed.add(effect.value);
      }
    }
    return createListFoldState(transaction.state, collapsed);
  },
  provide(field) {
    return EditorView.decorations.from(field, (value) => value.decorations);
  }
});

function dailyFlowListFolding() {
  return listFoldState;
}

function createListFoldState(state, collapsed) {
  const ranges = [];
  for (let lineNumber = 1; lineNumber <= state.doc.lines; lineNumber += 1) {
    const line = state.doc.line(lineNumber);
    const item = parseMarkdownListItem(line.text);
    const next = lineNumber < state.doc.lines
      ? parseMarkdownListItem(state.doc.line(lineNumber + 1).text)
      : null;
    if (!item || !next || next.indent <= item.indent) {
      continue;
    }

    const isCollapsed = collapsed.has(line.from);
    ranges.push(Decoration.widget({
      widget: new ListFoldWidget(line.from, isCollapsed),
      side: -1
    }).range(line.from));
    if (!isCollapsed) {
      continue;
    }
    ranges.push(Decoration.widget({
      widget: new ListFoldSummaryWidget(),
      side: 1
    }).range(line.to));

    for (let childNumber = lineNumber + 1; childNumber <= state.doc.lines; childNumber += 1) {
      const childLine = state.doc.line(childNumber);
      const child = parseMarkdownListItem(childLine.text);
      if (!child || child.indent <= item.indent) {
        break;
      }
      ranges.push(Decoration.line({ class: "daily-flow-cm-folded-line" }).range(childLine.from));
    }
  }
  return {
    collapsed,
    decorations: Decoration.set(ranges, true)
  };
}

function parseMarkdownListItem(text) {
  const match = /^(\s*)(?:[-*]\s+(?:\[[ xX]\]\s*)?)/.exec(text);
  if (!match) {
    return null;
  }
  return { indent: match[1].replace(/\t/g, "    ").length };
}

class ListFoldWidget extends WidgetType {
  constructor(position, collapsed) {
    super();
    this.position = position;
    this.collapsed = collapsed;
  }

  eq(other) {
    return other.position === this.position && other.collapsed === this.collapsed;
  }

  toDOM(view) {
    const button = document.createElement("button");
    button.className = "daily-flow-cm-fold-toggle";
    button.type = "button";
    button.setAttribute("aria-label", this.collapsed ? "Expand nested items" : "Collapse nested items");
    button.appendChild(createTickTickIcon(this.collapsed ? "chevron-right" : "chevron-down"));
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => {
      view.dispatch({ effects: toggleListFoldEffect.of(this.position) });
    });
    return button;
  }

  ignoreEvent() {
    return false;
  }
}

class ListFoldSummaryWidget extends WidgetType {
  toDOM() {
    const summary = document.createElement("span");
    summary.className = "daily-flow-cm-fold-summary";
    summary.textContent = "...";
    return summary;
  }
}

function buildDailyFlowMarkdownDecorations(view) {
  const builder = new RangeSetBuilder();
  for (const { from, to } of view.visibleRanges) {
    let pos = from;
    while (pos <= to) {
      const line = view.state.doc.lineAt(pos);
      addLineMarkdownDecorations(builder, line);
      if (line.to >= to) {
        break;
      }
      pos = line.to + 1;
    }
  }
  return builder.finish();
}

function addLineMarkdownDecorations(builder, line) {
  const text = line.text;
  const todo = /^(\s*)-\s+\[([ xX])\]\s?/.exec(text);
  if (todo) {
    const indent = todo[1];
    addListLineDecoration(builder, line, getMarkdownListDepth(indent));
    const markerFrom = line.from;
    const markerTo = line.from + todo[0].length;
    const checkedAt = line.from + indent.length + 3;
    builder.add(markerFrom, markerTo, Decoration.replace({
      widget: new TodoCheckboxWidget(todo[2].toLowerCase() === "x", checkedAt),
      inclusive: false
    }));
    addStrikeDecorations(builder, line);
    return;
  }

  const bullet = /^(\s*)[-*]\s+/.exec(text);
  if (bullet) {
    const indent = bullet[1];
    addListLineDecoration(builder, line, getMarkdownListDepth(indent));
    const markerFrom = line.from;
    const markerTo = line.from + bullet[0].length;
    builder.add(markerFrom, markerTo, Decoration.replace({
      widget: new BulletWidget(),
      inclusive: false
    }));
    addStrikeDecorations(builder, line);
    return;
  }

  const divider = /^(\s*)---\s*$/.exec(text);
  if (divider) {
    const markerFrom = line.from + divider[1].length;
    const markerTo = line.to;
    builder.add(markerFrom, markerTo, Decoration.replace({
      widget: new DividerWidget(),
      inclusive: false
    }));
    return;
  }

  addStrikeDecorations(builder, line);
}

function addListLineDecoration(builder, line, depth) {
  builder.add(line.from, line.from, Decoration.line({
    attributes: {
      class: depth > 0 ? "daily-flow-cm-list-line is-nested" : "daily-flow-cm-list-line",
      style: `--daily-flow-list-depth: ${depth}`
    }
  }));
}

function getMarkdownListDepth(indent) {
  const width = indent.replace(/\t/g, "  ").length;
  return width > 0 ? Math.max(1, Math.ceil(width / 2)) : 0;
}

function addStrikeDecorations(builder, line) {
  const pattern = /~~([^~]+)~~/g;
  let match = pattern.exec(line.text);
  while (match) {
    const from = line.from + match.index;
    const innerFrom = from + 2;
    const innerTo = from + match[0].length - 2;
    const to = from + match[0].length;
    builder.add(from, innerFrom, Decoration.replace({ inclusive: false }));
    builder.add(innerFrom, innerTo, Decoration.mark({ class: "daily-flow-cm-strike" }));
    builder.add(innerTo, to, Decoration.replace({ inclusive: false }));
    match = pattern.exec(line.text);
  }
}

class TodoCheckboxWidget extends WidgetType {
  constructor(checked, checkedAt) {
    super();
    this.checked = checked;
    this.checkedAt = checkedAt;
  }

  eq(other) {
    return other.checked === this.checked && other.checkedAt === this.checkedAt;
  }

  toDOM(view) {
    const checkbox = document.createElement("input");
    checkbox.className = "daily-flow-cm-todo";
    checkbox.type = "checkbox";
    checkbox.checked = this.checked;
    checkbox.addEventListener("mousedown", (event) => event.preventDefault());
    checkbox.addEventListener("change", () => {
      view.dispatch({
        changes: {
          from: this.checkedAt,
          to: this.checkedAt + 1,
          insert: this.checked ? " " : "x"
        }
      });
    });
    return checkbox;
  }

  ignoreEvent() {
    return false;
  }
}

class BulletWidget extends WidgetType {
  toDOM() {
    const bullet = document.createElement("span");
    bullet.className = "daily-flow-cm-bullet";
    return bullet;
  }
}

class DividerWidget extends WidgetType {
  toDOM() {
    const divider = document.createElement("span");
    divider.className = "daily-flow-cm-divider";
    return divider;
  }
}

function getEditorSlashCommands(commands) {
  const normalized = Array.isArray(commands)
    ? commands
        .filter((command) => command && typeof command.label === "string" && typeof command.insertText === "string")
        .filter((command) => command.label.trim() && command.insertText)
    : [];
  return normalized.length ? normalized : core.DEFAULT_SETTINGS.slashCommands;
}

function getCodeMirrorSlashTrigger(view) {
  if (!view) {
    return null;
  }
  const cursor = view.state.selection.main.head;
  const line = view.state.doc.lineAt(cursor);
  const before = line.text.slice(0, cursor - line.from);
  const match = /(?:^|\s)\/([^\s/]*)$/.exec(before);
  if (!match) {
    return null;
  }
  return {
    start: line.from + before.length - match[1].length - 1,
    end: cursor,
    query: match[1]
  };
}

function formatSlashCommandsInput(commands) {
  return commands
    .map((command) => `${command.label} | ${command.insertText.replace(/\n/g, "\\n")}`)
    .join("\n");
}

function parseSlashCommandsInput(value) {
  return String(value || "")
    .split("\n")
    .map((line) => {
      const separator = line.indexOf("|");
      if (separator === -1) {
        return null;
      }
      const rawInsertText = line.slice(separator + 1).replace(/^ /, "");
      return {
        label: line.slice(0, separator).trim(),
        insertText: rawInsertText.replace(/\\n/g, "\n")
      };
    })
    .filter(Boolean);
}

function scheduleLabel(schedule) {
  if (!schedule) return "";
  return " " + schedule.start + (schedule.end ? "–" + schedule.end : "");
}

class DailyFlowSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  configureFeishu(calendar, run) {
    const modal = new Modal(this.app);
    modal.titleEl.setText("连接飞书日历");
    const content = modal.contentEl;
    if (Platform.isMobile) content.addClass("daily-flow-mobile-feishu");
    content.createEl("p", { text: Platform.isMobile
      ? "请使用与电脑相同的飞书自建应用和团队账号。凭证加密保存在本机，打开 Obsidian 后自动同步。请只启用可信插件。"
      : "从飞书开放平台的「凭证与基础信息」复制应用凭证。凭证加密保存在本机。" });
    let appId, secret;
    new Setting(content).setName("App ID").addText(field => {
      appId = field.setPlaceholder("cli_…").inputEl;
    });
    new Setting(content).setName("App Secret").addText(field => {
      secret = field.inputEl;
      secret.type = "password";
      secret.autocomplete = "off";
    });
    if (!Platform.isMobile) {
      content.createEl("p", { text: "请开通日历用户权限和 offline_access，在「安全设置」添加以下重定向 URL 后发布版本。" });
      content.createEl("code", { text: calendar.redirect });
    }
    new Setting(content).addButton(button => button.setCta().setButtonText("保存并登录飞书").onClick(async () => {
      button.setDisabled(true);
      try { await calendar.importClient({ appId: appId.value, secret: secret.value }); }
      catch (error) { new Notice(error.message); button.setDisabled(false); return; }
      modal.close();
      run(() => calendar.connect());
    }));
    modal.onClose = () => { secret.value = ""; content.empty(); };
    modal.open();
  }

  showCalDavConfig(config) {
    const modal = new Modal(this.app);
    modal.titleEl.setText("iPhone 日历配置");
    const content = modal.contentEl;
    content.createEl("p", { text: "在 iPhone 的「设置 → App → 日历 → 日历账户 → 添加账户 → 其他」中选择 CalDAV 账户。请在关闭此窗口前填好以下信息。" });
    const inputs = [];
    for (const [label, key] of [["服务器", "server_address"], ["用户名", "user_name"], ["密码", "password"]]) {
      const row = new Setting(content).setName(label);
      const input = row.controlEl.createEl("input");
      input.type = key === "password" ? "password" : "text";
      input.readOnly = true;
      input.autocomplete = "off";
      input.setAttribute("aria-label", label);
      input.value = config[key];
      inputs.push(input);
      if (key === "password") {
        row.addButton(button => button.setButtonText("显示").onClick(() => {
          input.type = input.type === "password" ? "text" : "password";
          button.setButtonText(input.type === "password" ? "显示" : "隐藏");
        }));
      }
      row.addButton(button => button.setButtonText("复制").setTooltip("复制" + label).onClick(async () => {
        try {
          await navigator.clipboard.writeText(input.value);
          new Notice(label + "已复制");
        } catch { new Notice("复制失败，请手动选择并复制" + label + "。"); }
      }));
    }
    modal.onClose = () => {
      for (const input of inputs) input.value = "";
      content.empty();
    };
    modal.open();
  }

  showCalendar(container, calendar) {
    const name = calendar.provider.name;
    const connected = calendar.read("connected");
    const outlook = name === "Outlook";
    const setting = new Setting(container).setName(outlook ? "Outlook 提醒事项" : name + " 主日历");
    if (Platform.isMobile) setting.settingEl.addClass("daily-flow-mobile-feishu");
    const login = outlook ? "登录微软账号" : "连接 " + name + " 日历";
    const description = outlook
      ? "登录后自动同步定时待办和完成状态，提前 5 分钟提醒。请在 iPhone 为同一账号开启提醒事项。"
      : "连接后，带时间的待办会在开始前 5 分钟提醒。";
    setting.setDesc(calendar.status || (connected ? "已连接" : description));
    const run = async action => {
      setting.setDesc("正在处理…");
      try { await action(); }
      catch (error) { new Notice(error.message || "操作失败，请重试。"); }
      this.display();
    };
    if (!connected) {
      const configured = calendar.read("configured");
      if (calendar instanceof FeishuCalendar) {
        setting.setDesc(configured ? "登录后同步带时间的待办，开始前 5 分钟提醒。" : "首次登录需填写飞书自建应用的 App ID 和 App Secret。");
        if (configured) setting.addButton(b => b.setButtonText("修改应用凭证").onClick(() => this.configureFeishu(calendar, run)));
        setting.addButton(b => b.setButtonText("登录飞书").setCta().onClick(() => {
          if (configured) return run(() => calendar.connect());
          this.configureFeishu(calendar, run);
        }));
        return;
      }
      if (name === "Google") {
        const input = container.createEl("input", { attr: { type: "file", accept: ".json,application/json" } });
        input.hidden = true;
        input.onchange = () => run(async () => {
          const file = input.files[0];
          if (!file) return;
          let json;
          try { json = JSON.parse(await file.text()); }
          catch { throw new Error("请选择有效的 Google 桌面客户端 JSON 文件。"); }
          calendar.importClient(json);
        });
        setting.addButton(b => b.setButtonText("导入客户端").onClick(() => input.click()));
      }
      setting.addButton(b => b.setButtonText(login).setCta().onClick(() => run(() => calendar.connect())));
      if (name === "Google" && !configured) {
        setting.setDesc(calendar.defaultClient ? "客户端已配置。点击「连接 Google 日历」，在浏览器中登录 Google 账号。"
          : "首次导入已启用 Calendar API 的桌面 OAuth 客户端 JSON。");
      }
    } else {
      if (!calendar.enabled) setting.setDesc("已暂停。已有日程仍按原设置提醒，恢复后更新。");
      setting.addToggle(toggle => toggle.setValue(calendar.enabled).setTooltip(outlook ? "启用 Outlook 提醒事项同步" : "启用 " + name + " 日历同步")
        .onChange(enabled => run(() => calendar.setEnabled(enabled))));
      if (outlook && calendar.enabled && !calendar.reminders.state?.active) {
        setting.setDesc("请用同一微软账号登录，授权后自动同步待办，替换 DailyFlow 对应的旧日程。");
        setting.addButton(b => b.setButtonText(login).setCta().onClick(() => run(() => calendar.connect())));
      } else {
        if (outlook && calendar.enabled) setting.setDesc((calendar.status || "已连接") + " · 提前 5 分钟提醒");
        setting.addButton(b => b.setDisabled(!calendar.enabled).setButtonText("立即同步").onClick(() => run(() => calendar.sync())));
      }
      setting.addButton(b => b.setButtonText("断开连接").onClick(() => run(() => calendar.disconnect())));
      if (calendar instanceof FeishuCalendar && !Platform.isMobile) {
        new Setting(container).setName("Apple 日历同步")
          .setDesc("首次生成需在飞书开通并发布 calendar:settings.caldav:create 用户权限，再用同一团队账号授权。")
          .addButton(button => button.setButtonText("生成 CalDAV 配置")
            .setDisabled(!calendar.enabled || calendar.generatingCalDav === true).onClick(async () => {
              button.setDisabled(true).setButtonText("正在生成…");
              try {
                const config = await calendar.generateCalDav();
                if (!calendar.closed) this.showCalDavConfig(config);
              } catch (error) {
                if (!calendar.closed) new Notice(error.message || "生成 CalDAV 配置失败，请重试。");
              } finally {
                if (!calendar.closed) this.display();
              }
            }));
      }
    }
  }

  showSubscriptions(container) {
    const subscriptions = this.plugin.subscriptions;
    const run = async (button, action) => {
      button.setDisabled(true);
      try { await action(); }
      catch (error) { new Notice(error.message); }
      finally { button.setDisabled(false); }
      if (container.isConnected && !this.plugin.stopped) this.display();
    };
    container.createEl("h3", { text: "订阅日历" });
    if (!subscriptions.feeds.some(feed => feed.url === HOLIDAYS)) {
      new Setting(container).setName("中国节假日与调休")
        .setDesc("从 ical.muhan.org 订阅，每周自动更新。仅本机显示休、班、节日和节气。")
        .addButton(button => button.setButtonText("订阅").onClick(() => run(button, () => subscriptions.refresh(HOLIDAYS))));
    }
    for (const feed of subscriptions.feeds) {
      const status = feed.updated ? [
        new URL(feed.url).hostname, feed.events.length + " 条",
        "更新于 " + new Date(feed.updated).toLocaleString(),
        feed.skipped ? "已跳过 " + feed.skipped + " 条不支持的日程" : "",
        subscriptions.failed.has(feed.url) ? "更新失败，正在使用缓存" : ""
      ].filter(Boolean).join(" · ") : subscriptions.failed.has(feed.url) ? "首次更新失败，稍后自动重试" : "正在获取中国节假日安排…";
      const setting = new Setting(container).setName(feed.name).setDesc(status)
        .addButton(button => button.setButtonText("刷新").onClick(() => run(button, () => subscriptions.refresh(feed.url))))
        .addButton(button => button.setButtonText("退订").onClick(() => run(button, () => subscriptions.remove(feed.url))));
      if (!feed.updated) {
        const refreshStatus = () => {
          if (setting.settingEl.isConnected && !this.plugin.stopped) this.display();
        };
        subscriptions.pending.get(feed.url)?.then(refreshStatus, refreshStatus);
      }
    }
    new Setting(container).setName("添加公开日历")
      .setDesc("仅本机只读，每 6 小时更新。支持全天和定时日程，暂不展开重复规则。")
      .addButton(button => button.setButtonText("添加订阅").onClick(() => {
        const modal = new Modal(this.app);
        modal.titleEl.setText("订阅公开日历");
        let input;
        new Setting(modal.contentEl).setName("ICS 地址")
          .setDesc("仅使用可信的公开 HTTPS 或 webcal 地址。请勿粘贴含私人令牌的链接。")
          .addText(field => { input = field.setPlaceholder("https://…").inputEl; });
        new Setting(modal.contentEl).addButton(add => add.setCta().setButtonText("订阅").onClick(() => run(add, async () => {
          await subscriptions.refresh(input.value);
          modal.close();
        })));
        modal.open();
      }));
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "DailyFlow" });

    this.plugin.calendars?.forEach(calendar => this.showCalendar(containerEl, calendar));
    this.showSubscriptions(containerEl);
    containerEl.createEl("h3", { text: "常规" });

    new Setting(containerEl)
      .setName("显示数据文件夹")
      .setDesc("在本机的文件列表中显示 DailyFlow 文件夹。隐藏时仍可搜索和同步。")
      .addToggle(toggle => toggle.setValue(this.app.loadLocalStorage("daily-flow-show-data") === true)
        .onChange(show => {
          this.app.saveLocalStorage("daily-flow-show-data", show);
          this.plugin.showDataFolder(show);
        }));

    new Setting(containerEl)
      .setName("Default focus minutes")
      .addText((text) => {
        text.inputEl.type = "number";
        text.setValue(String(this.plugin.data.settings.defaultFocusMinutes));
        text.onChange(async (value) => {
          const minutes = Number(value);
          if (Number.isFinite(minutes) && minutes > 0) {
            await this.plugin.setDailyData(core.updateSettings(this.plugin.data, { defaultFocusMinutes: minutes }));
          }
        });
      });

    new Setting(containerEl)
      .setName("Week starts on")
      .addDropdown((dropdown) => {
        dropdown
          .addOption("monday", "Monday")
          .addOption("sunday", "Sunday")
          .setValue(this.plugin.data.settings.weekStartsOn)
          .onChange(async (value) => {
            await this.plugin.setDailyData(core.updateSettings(this.plugin.data, { weekStartsOn: value }));
          });
      });

    new Setting(containerEl)
      .setName("Show completed tasks")
      .addToggle((toggle) => {
        toggle
          .setValue(this.plugin.data.settings.showCompletedTasks)
          .onChange(async (value) => {
            await this.plugin.setDailyData(core.updateSettings(this.plugin.data, { showCompletedTasks: value }));
          });
      });

    new Setting(containerEl)
      .setName("Slash commands")
      .setDesc("One command per line: label | inserted markdown. Use \\n for line breaks.")
      .addTextArea((text) => {
        text.inputEl.rows = 5;
        text.setValue(formatSlashCommandsInput(this.plugin.data.settings.slashCommands));
        text.onChange(async (value) => {
          await this.plugin.setDailyData(core.updateSettings(this.plugin.data, {
            slashCommands: parseSlashCommandsInput(value)
          }));
        });
      });

    new Setting(containerEl)
      .setName("Export JSON")
      .setDesc("Copy all DailyFlow tasks, focus sessions, and settings to the clipboard.")
      .addButton((button) => {
        button.setButtonText("Copy JSON").onClick(async () => {
          try {
            await navigator.clipboard.writeText(JSON.stringify(this.plugin.data, null, 2));
            new Notice("DailyFlow data copied.");
          } catch (error) {
            new Notice("Could not copy DailyFlow data.");
          }
        });
      });
  }
}

function createEl(tag, className, text) {
  const element = document.createElement(tag);
  if (className) {
    for (const name of className.split(" ").filter(Boolean)) {
      element.addClass(name);
    }
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function shiftCalendarCells(container, incoming, shift) {
  for (let i = 0; i < Math.abs(shift); i++) {
    const outgoing = shift > 0 ? container.firstElementChild : container.lastElementChild;
    outgoing.remove();
  }
  if (shift < 0) container.prepend(incoming);
  else container.appendChild(incoming);
}

function appendPomodoroCount(parent, count) {
  if (!count) return;
  const badge = createEl("span", "daily-flow-pomodoro-count", String(count));
  badge.setAttribute("aria-label", `完成 ${count} 个番茄`);
  const icon = createEl("img");
  icon.src = tomatoIcon;
  icon.alt = "";
  icon.draggable = false;
  badge.prepend(icon);
  parent.appendChild(badge);
  return badge;
}

function createButton(icon, label, active) {
  const button = createEl("button", "daily-flow-icon-button");
  if (active) {
    button.addClass("is-active");
  }
  button.setAttribute("aria-label", label);
  button.setAttribute("title", label);
  button.textContent = icon;
  return button;
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return `${core.formatLocalDate(date)} ${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function chineseMonthDay(date, now) {
  const year = date.getFullYear() === now.getFullYear() ? "" : date.getFullYear() + "年";
  return `${year}${date.getMonth() + 1}月${date.getDate()}日`;
}

function formatChineseDate(value, now = new Date()) {
  const date = core.parseLocalDate(value);
  if (!date) {
    return "无日期";
  }
  const monthDay = chineseMonthDay(date, now);
  const today = core.parseLocalDate(core.formatLocalDate(now));
  const diff = today ? Math.round((date.getTime() - today.getTime()) / 86400000) : null;
  if (diff === 0) {
    return `今天, ${monthDay}`;
  }
  if (diff === 1) {
    return `明天, ${monthDay}`;
  }
  if (diff === 2) {
    return `后天, ${monthDay}`;
  }
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  if (diff !== null && diff > 2 && diff <= 7) {
    return `下${weekdays[date.getDay()]}, ${monthDay}`;
  }
  return `${weekdays[date.getDay()]}, ${monthDay}`;
}

module.exports = DailyFlowPlugin;
