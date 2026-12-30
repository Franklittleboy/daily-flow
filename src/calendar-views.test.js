const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("calendar views keep accepted month and week behavior", () => {
  assert.match(source, /core\.formatLunarDay\(cell\.date\)/);
  assert.match(source, /getVisibleMonthTaskCount\(/);
  assert.match(source, /daily-flow-day-overflow-row/);
  assert.match(source, /daily-flow-more-button/);
  assert.match(source, /openMonthDayList\(cell\.date\)/);
  assert.match(source, /renderMonthDayList\(main\)/);
  assert.match(source, /positionMonthDayListCard\(/);
  assert.match(source, /resetCalendarViewport\(/);
  assert.match(source, /getSlidingMonthCells\(/);
  assert.match(source, /clearCalendarSnapTimer\("week"\)/);
  assert.match(source, /clearCalendarSnapTimer\("month"\)/);
  assert.match(source, /getSlidingWeekPanels\(/);
  assert.match(source, /getVisibleWeekDays\(anchorDate\)/);
  assert.match(source, /tasksForDate\(date\)[\s\S]*Number\(a\.completed\) - Number\(b\.completed\)/s);
  assert.match(source, /weekdayLabels\(\)/);
  assert.match(source, /daily-flow-week-all-day/);
  assert.match(source, /daily-flow-week-resizer/);
  assert.match(source, /for \(let hour = 0; hour < 24; hour \+= 1\)/);
  assert.match(source, /timeScroll\.scrollTop = 8 \* 64/);
  assert.match(styles, /\.daily-flow-calendar-task\.is-todo/);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-more-button/);
  assert.match(styles, /\.daily-flow-month-day-list-card/);
  assert.match(styles, /\.daily-flow-week-viewport/);
  assert.match(styles, /\.daily-flow-month-viewport/);
  assert.match(styles, /\.daily-flow-day-overflow-row/);
  assert.doesNotMatch(source, /daily-flow-week-index/);
});

test("quarter-hour drops keep the event identity and duration and reject a range crossing midnight", () => {
  const { scheduleAt } = require("./calendar-layout");
  const existing = { start: "10:20", end: "11:05", zone: "Asia/Shanghai", key: "original" };
  assert.deepEqual(scheduleAt(existing, 552), { ...existing, start: "09:15", end: "10:00" });
  assert.deepEqual(scheduleAt(null, 60), { start: "01:00", end: "" });
  assert.equal(scheduleAt(existing, 1425), null);
});

test("overlapping focus sessions and appointments share a day column and free it after the overlap", () => {
  const { timedEntries, focusByDate } = require("./calendar-layout");
  const tasks = [
    { id: "a", title: "会议", schedule: { start: "10:15", end: "10:45" } },
    { id: "b", title: "电话", schedule: { start: "11:00" } },
    { id: "c", title: "全天" }
  ];
  const focusSessions = [{ taskId: "a", startedAt: "2026-12-14T10:00:00", endedAt: "2026-12-14T10:30:00" }];
  const sessions = focusByDate({ tasks, focusSessions }).get("2026-12-14");
  assert.equal(sessions[0].title, "会议");
  const entries = timedEntries(tasks, sessions);
  assert.deepEqual(entries.map(e => [e.column, e.columns]), [[0, 2], [1, 2], [0, 1]]);
});

test("free focus is counted once per session per day, outside timed lanes and task colors", () => {
  const { timedEntries, focusByDate } = require("./calendar-layout");
  const tasks = [{ id: "a", title: "自由专注", completed: true }, { id: "b", title: "报告" }];
  const session = { startedAt: "2026-12-14T10:00:00", actualMinutes: 10 };
  const focusSessions = [session, { ...session, mode: "stopwatch" }, { ...session, mode: "break" },
    { ...session, taskId: "a" }, { ...session, allocations: [{ taskId: null }, { taskId: "b" }] },
    { ...session, startedAt: "2026-12-15T08:00:00" }];
  const days = focusByDate({ tasks, focusSessions });
  const monday = days.get("2026-12-14");
  assert.equal(monday.length, 3);
  assert.equal(monday[0].freeSessions.length, 2);
  assert.equal(days.get("2026-12-15")[0].freeSessions.length, 1);
  assert.deepEqual(timedEntries([], monday).map(e => [e.title, e.completed]), [["自由专注", true], ["报告", false]]);
});

test("mobile week layout is local, and swipes move a full week without hijacking vertical scroll", () => {
  const { runInNewContext } = require("node:vm");
  const core = require("./core");
  const pluginModule = { exports: {} };
  runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, Date,
    require: name => name === "obsidian" ? {
      Platform: { isMobile: true }, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const plugin = { data: core.createEmptyData(), app: { loadLocalStorage: () => null } };
  const view = new pluginModule.exports.View({}, plugin);
  assert.equal(view.mobileWeekTimeline, false);
  plugin.app.loadLocalStorage = key => key === "daily-flow-week-layout" ? "timeline" : null;
  assert.equal(new pluginModule.exports.View({}, plugin).mobileWeekTimeline, true);
  view.render = () => {};
  view.calendarMode = "week";
  view.anchorDate = new Date(2026, 11, 28);
  const listeners = {};
  view.bindWeekSwipe({ addEventListener: (type, listener) => { listeners[type] = listener; } });
  const swipe = (dx, dy, cancel = false) => {
    const end = { clientX: 150 + dx, clientY: 230 + dy };
    listeners.touchstart({ touches: [{ clientX: 150, clientY: 230 }], target: { closest: () => null } });
    listeners.touchmove({ touches: [end], stopPropagation() {} });
    if (cancel) listeners.touchcancel();
    listeners.touchend({ changedTouches: [end], stopPropagation() {} });
    return core.formatLocalDate(view.anchorDate);
  };
  assert.equal(swipe(-75, 8), "2027-01-04");
  assert.equal(swipe(24, 0), "2027-01-04");
  assert.equal(swipe(50, -90), "2027-01-04");
  assert.equal(swipe(80, 0, true), "2027-01-04");
  assert.equal(swipe(60, 4), "2026-12-28");
  assert.match(source, /this\.section === "calendar" && this\.calendarMode === "week"[\s\S]*?切换到两列周览/);
  assert.match(source, /row\.setAttribute\("aria-pressed", String\(first === days\[0\]\)\)/);
  assert.match(styles, /\.daily-flow-week-overview\s*{[^}]*grid-template-columns: repeat\(2,/);
});

test("calendar badges count only tomatoes completed on the scheduled date, including after rescheduling", () => {
  const { focusByDate, timedEntries } = require("./calendar-layout");
  const tasks = [{ title: "报告", id: "a", dueDate: "2026-12-14", schedule: { start: "10:00" } },
    { title: "报告", id: "b", dueDate: "2026-12-14" }];
  const session = { taskId: "a", mode: "pomodoro", completed: true,
    startedAt: "2026-12-14T10:00:00", endedAt: "2026-12-14T10:25:00" };
  const focusSessions = [session, { ...session, startedAt: "2026-12-15T10:00:00", endedAt: "2026-12-15T10:25:00" },
    { ...session, completed: false }, { ...session, mode: "stopwatch" },
    { ...session, taskId: null, allocations: [{ taskId: "b", seconds: 1500 }] }, { ...session, taskId: null }];
  const days = focusByDate({ tasks, focusSessions });
  const monday = days.get("2026-12-14");
  assert.equal(monday.length, 1);
  assert.equal(monday[0].freeSessions.length, 1);
  assert.equal(timedEntries(tasks, monday).length, 1);
  assert.equal(days.get("2026-12-15")?.length || 0, 0);
  const { countPomodoros } = require("./core");
  const { byDate, byScheduledTask } = countPomodoros(focusSessions, tasks);
  assert.deepEqual([...byScheduledTask], [["a", 1], ["b", 1]]);
  assert.equal(byDate.get("2026-12-14"), 3);
  assert.equal(byDate.get("2026-12-15"), 1);
  tasks[0].dueDate = "2026-12-16";
  const moved = countPomodoros(focusSessions, tasks);
  assert.equal(moved.byScheduledTask.has("a"), false);
  assert.deepEqual(moved.byDate, byDate);
  const overnight = { ...session, startedAt: "2026-12-15T23:50:00", endedAt: "2026-12-16T00:15:00" };
  assert.equal(countPomodoros([...focusSessions, overnight], tasks).byScheduledTask.get("a"), 1);
});

test("calendar right click opens the existing task menu without opening its editor or consuming long presses", () => {
  const pluginModule = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule,
    require: name => name === "obsidian" ? {
      ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const view = Object.create(pluginModule.exports.View.prototype);
  view.section = "calendar";
  view.plugin = { data: { tasks: [{ id: "a" }] } };
  let menus = 0;
  view.renderTaskContextMenu = () => menus++;
  const event = { target: { closest: selector => selector === "[data-pomodoro-task]" ? { dataset: { pomodoroTask: "a" } } : null },
    clientX: 12, clientY: 55, preventDefault() {}, stopPropagation() {} };
  view.openCalendarContextMenu({ ...event, pointerType: "touch" });
  assert.equal(menus, 0);
  view.openCalendarContextMenu(event);
  assert.equal(menus, 1);
  assert.equal(view.contextMenuTaskId, "a");
  assert.equal(view.contextMenuPosition.y, 55);
  assert.equal(view.activeTaskDetailId, undefined);
});

test("scrolling across both calendar buffers keeps contiguous dates and a stable time of day", () => {
  const core = require("./core");
  const pluginModule = { exports: {} };
  const fragment = () => ({ children: [], appendChild(node) { this.children.push(node); } });
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, Date, document: { createDocumentFragment: fragment },
    ResizeObserver: class { observe() {} },
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const view = new pluginModule.exports.View({}, { data: core.createEmptyData() });
  const initial = new Date(2026, 11, 28);
  const header = {};
  const style = { setProperty() {} };
  const viewport = {
    isConnected: true, clientWidth: 752, offsetWidth: 752, clientHeight: 600, style,
    previousElementSibling: { style: {} }, parentElement: { style, closest: () => viewport },
    closest: () => viewport, querySelector: () => header,
    addEventListener(type, fn) { if (type === "scroll") this.scroll = fn; }
  };
  view.calendarMode = "week";
  view.anchorDate = initial;
  view.weekScrollTop = 640;
  const row = { clientWidth: 700, addEventListener() {} };
  const days = view.getSlidingWeekPanels(initial).flatMap(date => view.getVisibleWeekDays(date));
  view.setupWeekViewport(viewport, row, row, (incoming, shift) => {
    if (shift > 0) {
      days.splice(0, shift);
      days.push(...incoming);
    } else {
      days.splice(shift);
      days.unshift(...incoming);
    }
  });
  for (const direction of [1, -1]) {
    for (let i = 0; i < 12; i++) {
      const expected = core.addDays(view.anchorDate, direction * 5);
      viewport.scrollLeft += direction * 500;
      viewport.scroll();
      assert.equal(viewport.scrollTop, 640);
      assert.equal(row.scrollLeft, viewport.scrollLeft);
      assert.equal(view.anchorDate.getTime(), expected.getTime());
      const index = viewport.scrollLeft / 100;
      assert.deepEqual(days.slice(index, index + 7), view.getVisibleWeekDays(expected));
    }
  }

  view.calendarMode = "month";
  view.monthRowHeight = 120;
  view.monthVisibleTaskCount = 3;
  view.fillCalendarPomodoros = () => {};
  const { cells, initialWeekIndex } = view.getSlidingMonthCells(initial);
  const makeDay = ({ date }) => ({ dataset: { date }, classList: { toggle() {} } });
  const grid = {
    children: cells.map(makeDay),
    get childElementCount() { return this.children.length; },
    get firstElementChild() { return { ...this.children[0], remove: () => this.children.shift() }; },
    get lastElementChild() { return { remove: () => this.children.pop() }; },
    appendChild(part) { this.children.push(...part.children); },
    prepend(part) { this.children.unshift(...part.children); }
  };
  viewport.firstElementChild = grid;
  view.setupMonthViewport(viewport, initialWeekIndex, makeDay);
  for (const direction of [-1, 1]) {
    for (let i = 0; i < 20; i++) {
      const expected = core.addDays(view.anchorDate, direction * 28);
      viewport.scrollTop += direction * 480;
      viewport.scroll();
      assert.equal(view.anchorDate.getTime(), expected.getTime());
      assert.equal(grid.childElementCount, cells.length);
      const index = viewport.scrollTop / view.monthRowHeight * 7;
      assert.equal(grid.children[index].dataset.date, core.formatLocalDate(expected));
    }
  }
  assert.equal(view.anchorDate.getTime(), initial.getTime());
});

test("visible desktop views and reminder windows poll for Outlook completions, mobile keeps its normal sync", async () => {
  const { runInNewContext } = require("node:vm");
  for (const platform of ["isMobile", "isMacOS", "isWin"]) {
    const mobile = platform === "isMobile";
    const timers = new Map(), events = {}, document = { hidden: false };
    let polls = 0, syncs = 0, visible = true;
    class Outlook {
      constructor() { this.reminders = { pollCompletions: () => polls++ }; }
      sync() { syncs++; }
    }
    class Other { sync() {} update() {} check() {} }
    const mocks = {
      obsidian: { Platform: { [platform]: true, isDesktopApp: !mobile },
        Plugin: class {}, PluginSettingTab: class {}, Modal: class {}, ItemView: class {} },
      "./vault-store": { VaultStore: class { async open() { return require("./core").createEmptyData(); } } },
      "./google-calendar": { GoogleCalendar: Other, OutlookCalendar: Outlook },
      "./feishu-calendar": { FeishuCalendar: Other },
      "./feishu-mobile": { MobileOutlookCalendar: Outlook, MobileFeishuCalendar: Other },
      "./desktop-focus-display": { DesktopFocusDisplay: Other },
      "./mac-focus-menu": { MacFocusMenu: Other },
      "./desktop-task-reminders": { DesktopTaskReminders: Other }
    };
    const mod = { exports: {} };
    runInNewContext(source, { module: mod, require: name => mocks[name] || require(name), document,
      window: { setInterval(fn, ms) { timers.set(ms, fn); } } });
    const plugin = new mod.exports();
    const view = { containerEl: { getClientRects: () => visible ? [1] : [] } };
    plugin.app = { workspace: { onLayoutReady() {}, getLeavesOfType: () => [{ view }] }, loadLocalStorage() {} };
    plugin.loadData = async () => ({});
    plugin.register = plugin.registerInterval = plugin.addSettingTab = plugin.addCommand = () => {};
    plugin.registerDomEvent = (_, name, handler) => { events[name] = handler; };
    await plugin.initialize();
    document.activeElement = { closest: () => true };
    assert.equal(plugin.deferTaskRefresh, mobile);
    assert.equal(syncs, 1);
    timers.get(60000)();
    assert.equal(syncs, 2);
    if (mobile) {
      assert.equal(timers.has(10000), false);
      assert.equal(events.focus, undefined);
      events.visibilitychange();
      assert.equal(syncs, 3);
      continue;
    }
    events.focus();
    events.focus();
    assert.equal(polls, 1);
    timers.get(10000)();
    document.hidden = true;
    timers.get(10000)();
    document.hidden = false;
    visible = false;
    timers.get(10000)();
    assert.equal(polls, 2);
    plugin.desktopReminders.visible = [{ task: { id: "reminder" } }];
    timers.get(10000)();
    assert.equal(polls, 3);
    assert.equal(syncs, 2);
  }
});

test("a focused desktop title accepts a checkmark but protects a concurrent title edit", () => {
  const mod = { exports: {} };
  const active = { closest: () => true, matches: () => true };
  require("node:vm").runInNewContext(source, { module: mod, document: { activeElement: active },
    require: name => name === "obsidian" ? {
      Platform: { isDesktopApp: true }, Plugin: class {}, PluginSettingTab: class {}, Modal: class {}, ItemView: class {}
    } : require(name)
  });
  const plugin = new mod.exports();
  const view = { activeTaskDetailId: "a", containerEl: { contains: node => node === active } };
  plugin.app = { workspace: { getLeavesOfType: () => [{ view }] } };
  const task = { id: "a", title: "原始标题" };
  plugin.data = { tasks: [task] };
  assert.equal(plugin.editingChangedContent({ tasks: [{ ...task, completed: true }] }), false);
  assert.equal(plugin.editingChangedContent({ tasks: [{ ...task, title: "其他设备修改" }] }), true);
});

test("habit bars surround existing day rows in stable order and stay out of timed lanes", () => {
  const pluginModule = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule,
    require: name => name === "obsidian" ? {
      ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const view = Object.create(pluginModule.exports.View.prototype);
  const tasks = [{ id: "a" }, { id: "b", completed: true }];
  view.tasksForDate = () => tasks;
  const date = "2026-12-21";
  assert.equal(view.calendarRows(date), tasks);
  view.calendarHabits = day => day === date ? [
    { id: "done", completed: true }, { id: "first" }, { id: "second" }
  ] : [];
  assert.deepEqual(Array.from(view.calendarRows(date), entry => entry.id), ["first", "second", "a", "b", "done"]);
  assert.equal(view.calendarRows("2026-12-22"), tasks);
  assert.equal(tasks.length, 2);
  assert.match(source, /timedEntries\(this.tasksForDate\(date\)/);
});

test("the habit context menu targets the clicked calendar day even for a past entry", () => {
  const page = readFileSync(path.resolve(__dirname, "habit-page.js"), "utf8");
  const module = { exports: {} };
  const calls = [];
  require("node:vm").runInNewContext(page + "\ndayMenu = (...args) => capture(...args);", {
    module, require, capture: (...args) => calls.push(args)
  });
  const item = { habit: { name: "阅读" }, records: { "2026-12-20": { status: "done" } } };
  const ui = { app: { loadLocalStorage() {} }, store: { overview: () => [item] } };
  const entries = module.exports.calendarHabits({}, ui, "2026-12-22");
  const event = {};
  entries("2026-12-20")[0].context(event);
  assert.deepEqual(calls, [[ui, item, "2026-12-20", event, "calendar"]]);
});

test("calendar scheduler ignores notes, sorting and display settings but keeps timed changes and retries", () => {
  const mod = { exports: {} };
  require("node:vm").runInNewContext(source, { module: mod, require: name => name === "obsidian" ? {
    ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
  } : require(name) });
  const plugin = new mod.exports();
  let calls = 0;
  plugin.calendars = [{ sync: () => calls++ }];
  const task = { id: "a", title: "A", dueDate: "2026-12-01", schedule: { key: "key", start: "09:00" } };
  const update = row => { plugin.data = { tasks: [row, { id: "b", title: "B" }] }; plugin.syncCalendars(); };
  update(task);
  update({ ...task, note: "输入正文", listRank: 3, attachments: [{}] });
  plugin.syncCalendars();
  assert.equal(calls, 1);
  plugin.syncCalendars(true);
  update({ ...task, title: "C" });
  update({ ...task, schedule: { ...task.schedule, start: "10:00" } });
  update({ ...task, completed: true });
  update({ ...task, schedule: undefined });
  assert.equal(calls, 6);
});
