const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("task detail keeps accepted sidebar, markdown, attachment, and menu behavior", () => {
  assert.match(source, /daily-flow-task-resizer/);
  assert.match(source, /daily-flow-detail-card/);
  assert.match(source, /daily-flow-detail-md-body/);
  assert.match(source, /daily-flow-image-preview-layer/);
  assert.match(source, /renderTaskContextMenu/);
  assert.match(source, /renderDetailDatePicker/);
  assert.match(styles, /\.daily-flow-detail-card\.is-panel\s*{/);
});

test("task columns keep navigation, headers, title, and footer outside scrolling content", () => {
  assert.match(source, /const listScroll = createEl\("div", "daily-flow-task-list-scroll"\)/);
  assert.match(source, /list\.appendChild\(listScroll\)/);
  assert.match(
    source,
    /content\.appendChild\(this\.renderTaskMarkdownBody\(task, checklistToggle/
  );
  assert.match(source, /card\.appendChild\(titleRow\);\s*const content = createEl\("div", "daily-flow-detail-content"\)/s);
  assert.match(styles, /\.daily-flow-task-sidebar\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.daily-flow-task-list-pane\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.daily-flow-task-list-pane\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.daily-flow-task-list-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-detail-title-row\s*{[^}]*flex:\s*0 0 auto/s);
  assert.match(styles, /\.daily-flow-detail-content\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-detail-footer\s*{[^}]*flex:\s*0 0 auto/s);
});

test("task menus close on outside pointer input without closing on menu input", () => {
  assert.match(source, /doc\.addEventListener\("pointerdown", outside, true\)/);
  assert.match(source, /!panel\.contains\(event\.target\) && !anchor\.contains\?\.\(event\.target\)/);
  assert.match(source, /closeFloatingPopup\?\.\(\)/);
});

test("task markdown lists support indentation and collapsible nested items", () => {
  assert.match(source, /indentWithTab/);
  assert.match(source, /dailyFlowListFolding\(\)/);
  assert.match(source, /class ListFoldWidget extends WidgetType/);
  assert.match(source, /daily-flow-cm-fold-toggle/);
  assert.match(source, /daily-flow-cm-folded-line/);
  assert.match(styles, /\.daily-flow-cm-fold-toggle\s*{/);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-line\.daily-flow-cm-folded-line\s*{[^}]*display:\s*none !important/s);
});

test("only the item that hides descendants shows a spaced collapsed summary", () => {
  assert.match(source, /class ListFoldSummaryWidget extends WidgetType/);
  assert.match(source, /summary\.className = "daily-flow-cm-fold-summary"/);
  assert.match(source, /summary\.textContent = "\.\.\."/);
  assert.match(
    source,
    /if \(!isCollapsed\)\s*{\s*continue;\s*}\s*ranges\.push\(Decoration\.widget\({\s*widget: new ListFoldSummaryWidget\(\),\s*side: 1\s*}\)\.range\(line\.to\)\)/s
  );
  assert.match(styles, /\.daily-flow-cm-fold-summary\s*{[^}]*margin-left:\s*1em/s);
});

test("nested markdown items show TickTick-like depth guides and keep the parent visible", () => {
  assert.match(source, /getMarkdownListDepth\(indent\)/);
  assert.match(source, /daily-flow-cm-list-line/);
  assert.match(source, /--daily-flow-list-depth/);
  assert.match(source, /childLine\.from/);
  assert.match(source, /"chevron-down":\s*'<svg/);
  assert.match(source, /"chevron-right":\s*'<svg/);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-line\.daily-flow-cm-list-line\s*{[^}]*padding-left:\s*calc\(var\(--daily-flow-list-depth\) \* 1em\)/s);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-content\s*{[^}]*padding-left:\s*24px/s);
  assert.match(styles, /\.daily-flow-cm-fold-toggle\s*{[^}]*opacity:\s*0/s);
  assert.match(styles, /\.daily-flow-cm-fold-toggle\s*{[^}]*pointer-events:\s*none/s);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-line:hover \.daily-flow-cm-fold-toggle\s*{[^}]*opacity:\s*1/s);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-line:hover \.daily-flow-cm-fold-toggle\s*{[^}]*pointer-events:\s*auto/s);
  assert.match(styles, /--daily-flow-list-marker-size:\s*16px/);
  assert.match(styles, /--daily-flow-list-marker-center:\s*calc\(var\(--daily-flow-list-marker-size\) \/ 2\)/);
  assert.match(styles, /\.daily-flow-cm-list-line\.is-nested::before\s*{[^}]*top:\s*0[^}]*bottom:\s*0/s);
  assert.match(styles, /\.daily-flow-cm-list-line\.is-nested::before\s*{[^}]*width:\s*calc\(var\(--daily-flow-list-depth\) \* 1em\)/s);
  assert.match(styles, /\.daily-flow-cm-list-line\.is-nested::before\s*{[^}]*repeating-linear-gradient\([^}]*var\(--daily-flow-list-marker-center\)[^}]*var\(--daily-flow-line-strong\)/s);
  assert.match(styles, /\.daily-flow-cm-bullet\s*{[^}]*margin:\s*0 13\.5px 3px 5\.5px/s);
});

test("task list scroll position survives task detail rerenders", () => {
  assert.match(source, /this\.taskListScrollPositions = new Map\(\)/);
  assert.match(source, /this\.rememberTaskListScrollPosition\(\)/);
  assert.match(source, /listScroll\.dataset\.filter = this\.taskFilter/);
  assert.match(source, /const listScrollTop = this\.taskListScrollPositions\.get\(this\.taskFilter\) \|\| 0/);
  assert.match(source, /main\.appendChild\(board\);\s*listScroll\.scrollTop = listScrollTop/s);
  assert.match(source, /this\.taskListScrollPositions\.set\(filter, listScroll\.scrollTop\)/);
});

test("task groups are collapsible and persist their state", () => {
  assert.match(source, /renderTaskGroup\(container, key, title, tasks\)/);
  assert.match(source, /daily-flow-task-group-toggle/);
  assert.match(source, /collapsedTaskGroups/);
  assert.match(source, /core\.updateSettings\(this\.plugin\.data, \{\s*collapsedTaskGroups:/s);
  assert.match(styles, /\.daily-flow-task-group-toggle\s*\{/);
});

test("task rows match TickTick content and overdue indicators", () => {
  assert.match(source, /hasTaskChildContent\(task\)/);
  assert.match(source, /daily-flow-task-content-check/);
  assert.match(source, /taskOverdueDays\(task\)/);
  assert.match(source, /`过期 \$\{overdueDays\} 天`/);
  assert.match(source, /date\.addClass\("is-overdue"\)/);
  assert.match(styles, /\.daily-flow-task-content-check\s*\{/);
  assert.match(styles, /\.daily-flow-task-date\.is-overdue\s*\{[^}]*color:\s*#ef4444/s);
  assert.match(styles, /\.daily-flow-task-row\s*\{[^}]*align-items:\s*center/s);
});

test("task groups and task titles align to the left edge", () => {
  assert.match(styles, /\.daily-flow-task-group-toggle\s*\{[^}]*justify-content:\s*flex-start/s);
  assert.match(styles, /\.daily-flow-task-body\s*\{[^}]*align-items:\s*flex-start/s);
  assert.match(styles, /\.daily-flow-task-title\s*\{[^}]*text-align:\s*left/s);
});

test("selected tasks use one TickTick-like surface with an inline title editor", () => {
  assert.match(source, /renderInlineTaskTitle\(task\)/);
  assert.match(source, /daily-flow-task-title-input/);
  assert.match(source, /core\.updateTask\(this\.plugin\.data, task\.id, \{ title: nextTitle \}\)/);
  assert.match(styles, /\.daily-flow-task-row\.is-selected\s*\{[^}]*background:\s*var\(--daily-flow-soft\)/s);
  assert.match(styles, /\.daily-flow-task-row\.is-selected \.daily-flow-task-body/s);
  assert.match(styles, /\.daily-flow-task-title-input\s*\{[^}]*background:\s*transparent/s);
});

test("inline task title editing focuses at the end without drawing an input box", () => {
  assert.match(source, /this\.pendingInlineTaskTitleFocusId = task\.id/);
  assert.match(source, /input\.setSelectionRange\(input\.value\.length, input\.value\.length\)/);
  assert.match(styles, /\.daily-flow-task-row\.is-selected \.daily-flow-task-title-input\s*\{[^}]*border:\s*0 !important/s);
  assert.match(styles, /\.daily-flow-task-row\.is-selected \.daily-flow-task-title-input\s*\{[^}]*background:\s*transparent !important/s);
  assert.match(styles, /\.daily-flow-task-row\.is-selected \.daily-flow-task-title-input\s*\{[^}]*box-shadow:\s*none !important/s);
});

test("tasks with child content use the dedicated TickTick-like marker", () => {
  assert.match(source, /createTickTickIcon\("task-content"\)/);
  assert.match(source, /"task-content":\s*'<svg/);
  assert.match(styles, /\.daily-flow-task-content-check\s*\{[^}]*border:\s*0/s);
});

test("dragging between tied inline positions preserves checklist identities and group dates", () => {
  const core = require("./core");
  const data = core.normalizeData({ tasks: ["a", "b", "c"].map(id => ({
    id, title: id, dueDate: "2026-12-16", createdAt: "2026-12-14T10:00:00Z",
    subtasks: [{ id: "sub-" + id, title: id, completed: true }]
  })) });
  const result = core.moveTask(data, "c", ["a", "b", "c"], 1);
  assert.deepEqual(core.sortTasks(result.tasks).map(task => task.id), ["a", "c", "b"]);
  assert.deepEqual(result.tasks[2].subtasks, data.tasks[2].subtasks);
  assert.equal(result.tasks[2].dueDate, "2026-12-16");
  assert.equal(core.updateTask(result, "c", { dueDate: "2026-12-17" }).tasks[2].listRank, undefined);
});

test("touch drag lifts the whole task or checklist row, keeping the original grab point", () => {
  const drag = readFileSync(path.resolve(__dirname, "task-drag.js"), "utf8");
  assert.match(source, /bindTaskDrag\(Platform\.isMobile \? row : handle/);
  assert.match(drag, /source\.cloneNode\(true\)/);
  assert.match(drag, /transformOrigin: \(start\.clientX - rect\.left\)/);
  assert.match(drag, /lift\.inert = true/);
  assert.match(drag, /lift\?\.remove\(\)/);
});

test("today's list label shows only the start time, including after in-place changes", async () => {
  const core = require("./core");
  const pluginModule = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, CSS: { escape: id => id },
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const view = Object.create(pluginModule.exports.View.prototype);
  const today = core.formatLocalDate(new Date());
  const tomorrow = core.formatLocalDate(core.addDays(new Date(), 1));
  const schedule = { start: "15:30", end: "16:30" };
  assert.equal(view.taskDateLabel({ dueDate: today }), "今天");
  assert.equal(view.taskDateLabel({ dueDate: today, schedule }), "15:30");
  assert.equal(view.taskDateLabel({ dueDate: tomorrow, schedule }), tomorrow.startsWith(today.slice(0, 4)) ? tomorrow.slice(5) : tomorrow);
  const date = { setAttribute(_, label) { this.label = label; } };
  view.containerEl = { querySelector: () => date };
  view.plugin = { data: core.createTask(core.createEmptyData(), { title: "测试", dueDate: today }),
    async setDailyData(data) { this.data = data; } };
  await view.setTaskDueDate(view.plugin.data.tasks[0], today, { start: "00:00" }, true);
  assert.equal(date.textContent, "00:00");
  assert.match(date.label, /00:00/);
});

test("pasted images stay at the selection and are verified before the note is saved", async () => {
  const { EditorState } = require("@codemirror/state");
  const pluginModule = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports.paste = pasteTaskImages;", {
    module: pluginModule, crypto: require("node:crypto"),
    require: name => name === "obsidian" ? {
      ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const Plugin = pluginModule.exports;
  const images = new Map();
  const view = { state: EditorState.create({ doc: "上下" }),
    dispatch(spec) { this.state = this.state.update(spec).state; } };
  const file = { type: "image/png", arrayBuffer: async () => new ArrayBuffer(3) };
  const paste = (pos, clipboardData) => {
    view.dispatch({ selection: { anchor: pos } });
    return Plugin.paste({ clipboardData, preventDefault() {}, stopPropagation() {} }, view, images);
  };
  assert.equal(paste(0, { files: [] }), false);
  paste(1, { items: [{ getAsFile: () => file }] });
  paste(0, { files: [file] });
  paste(view.state.doc.length, { files: [file, file] });
  const note = view.state.doc.toString();
  assert.equal(images.size, 4);
  const [middle, first, third, last] = [...images.keys()];
  assert.equal(note, `![[${first}]]\n上\n![[${middle}]]\n下\n![[${third}]]\n![[${last}]]\n`);
  const plugin = new Plugin();
  const writes = [];
  plugin.pendingSave = Promise.resolve();
  plugin.store = {
    async writeAttachment(path, bytes) { assert.equal(bytes.byteLength, 3); writes.push(path); },
    async save() { writes.push("note"); }
  };
  await plugin.persist({ tasks: [{ note: note.replace(`![[${last}]]`, "") }] }, images);
  assert.deepEqual(writes, [middle, first, third, "note"]);
});

test("desktop image save suggests only the filename, respects cancellation and preserves original bytes", async () => {
  const pluginModule = { exports: {} };
  const writes = [];
  const dialog = {
    async showSaveDialog({ defaultPath }) {
      assert.equal(defaultPath, "示例.jpg");
      return { canceled: this.canceled, filePath: "/chosen/photo.jpg" };
    }
  };
  require("node:vm").runInNewContext(source + "\nmodule.exports.saveImage = saveTaskImage;", {
    module: pluginModule,
    window: { electron: { remote: { dialog } }, require(name) {
      assert.equal(name, "fs");
      return { promises: { writeFile: (file, bytes) => writes.push([file, [...bytes]]) } };
    } },
    require: name => name === "obsidian" ? {
      Platform: { isDesktopApp: true }, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const original = new Blob([Uint8Array.of(255, 216, 0, 123)], { type: "image/jpeg" });
  dialog.canceled = true;
  await pluginModule.exports.saveImage("路径/示例.jpg", original);
  assert.deepEqual(writes, []);
  dialog.canceled = false;
  await pluginModule.exports.saveImage("路径\\示例.jpg", original);
  assert.deepEqual(writes, [["/chosen/photo.jpg", [255, 216, 0, 123]]]);
});

test("inbox groups are disjoint through day seven across years and preserve the existing next-seven-days view", () => {
  const core = require("./core");
  const now = new Date(2026, 11, 30, 23, 59);
  const tasks = [-1, 0, 1, 2, 7, 8, null].map(offset => ({
    id: String(offset), dueDate: offset == null ? null : core.formatLocalDate(core.addDays(now, offset))
  }));
  tasks.push({ ...tasks[2], id: "done", completed: true, createdAt: "2026-01-01" });
  const groups = core.groupInboxTasks(tasks.reverse(), now);
  assert.deepEqual(Object.fromEntries(Object.entries(groups).map(([key, rows]) => [key, rows.map(t => t.id)])), {
    overdue: ["-1"], today: ["0"], tomorrow: ["1"], next7: ["2", "7"], future: ["8"], noDate: ["null"]
  });
  assert.deepEqual(core.getNextDaysTasks(tasks, 7, now).map(t => t.id), ["0", "1", "2", "7"]);
});

test("cross-year list and detail dates include the year without changing the time of today's tasks", () => {
  const pluginModule = { exports: {} };
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, Date: class extends Date {
      constructor(...args) { super(...(args.length ? args : [2026, 11, 31, 12])); }
    },
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : name === "./core" ? { ...require(name), isToday: value => value === "2026-12-31" } : require(name)
  });
  const view = Object.create(pluginModule.exports.View.prototype);
  const task = { dueDate: "2027-12-18", schedule: { start: "15:30" } };
  assert.equal(view.taskDateLabel(task), "2027-12-18");
  assert.equal(view.taskDetailDateLabel(task), "周六, 2027年12月18日");
  assert.equal(view.taskDetailDateLabel({ dueDate: "2027-01-01" }), "明天, 2027年1月1日");
  assert.equal(view.taskDateLabel({ dueDate: "2025-12-18", completed: true }), "2025-12-18");
  assert.equal(view.taskDateLabel({ dueDate: "2025-12-18" }), "2025-12-18");
  assert.match(view.taskDetailDateLabel({ dueDate: "2025-12-18" }), /^2025年12月18日, 延期/);
  assert.equal(view.taskDateLabel({ dueDate: "2026-12-18", completed: true }), "12-18");
  assert.equal(view.taskDateLabel({ ...task, dueDate: "2026-12-31" }), "15:30");
});

test("quick add keeps a date and time per draft and resets to today only after saving", async () => {
  const core = require("./core");
  const pluginModule = { exports: {} };
  const document = { createElement: () => ({
    children: [], addClass() {}, setAttribute() {}, classList: { toggle() {} },
    append(...nodes) { this.children.push(...nodes); },
    addEventListener(name, handler) { this["on" + name] = handler; },
    focus() { this.focused = true; this.onfocus?.(); }
  }) };
  require("node:vm").runInNewContext(source + "\nmodule.exports.View = DailyFlowView;", {
    module: pluginModule, document,
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}, Notice: class {}
    } : require(name)
  });
  const view = Object.create(pluginModule.exports.View.prototype);
  const today = core.formatLocalDate(new Date());
  const tomorrow = core.formatLocalDate(core.addDays(new Date(), 1));
  const tasks = () => view.plugin.data.tasks;
  view.plugin = { data: core.createEmptyData(), async setDailyData(data) { this.data = data; } };
  view.quickTaskDrafts = new Map();
  let select;
  view.renderDetailDatePicker = (anchor, date, callback) => { select = callback; };
  const open = filter => {
    view.taskFilter = filter;
    const form = view.renderQuickAdd(filter);
    const [, input, button] = form.children;
    return { input, button, label: button.children[1].textContent, submit: () => form.onsubmit({ preventDefault() {} }) };
  };
  const first = open("inbox");
  assert.equal(first.label, "今天");
  assert.equal(first.button.type, "button");
  first.button.onclick();
  select(tomorrow, { start: "15:30", end: "16:30" }, true);
  assert.ok(!first.input.focused);
  first.input.value = "约会";
  first.input.oninput();
  assert.equal(open("today").label, "今天");
  const draft = open("inbox");
  assert.equal(draft.input.value, "约会");
  assert.equal(draft.label, "明天 15:30–16:30");
  assert.equal(tasks().length, 0);
  await draft.submit();
  assert.equal(tasks()[0].dueDate, tomorrow);
  assert.equal(tasks()[0].schedule.start, "15:30");
  assert.equal(tasks()[0].schedule.end, "16:30");
  const next = open("inbox");
  assert.equal(next.label, "今天");
  assert.equal(next.input.value, "");
  next.input.value = "默认日期";
  await next.submit();
  assert.equal(tasks()[1].dueDate, today);
  assert.equal(tasks()[1].schedule, undefined);
  const cleared = open("inbox");
  cleared.input.value = "随时";
  cleared.input.oninput();
  cleared.button.onclick();
  select(null, null, false);
  assert.equal(cleared.input.focused, true);
  const save = view.plugin.setDailyData;
  view.plugin.setDailyData = async () => { throw new Error("offline"); };
  await cleared.submit();
  assert.equal(open("inbox").label, "无日期");
  assert.equal(cleared.button.disabled, false);
  view.plugin.setDailyData = save;
  await cleared.submit();
  assert.equal(tasks()[2].dueDate, null);
  assert.equal(open("inbox").label, "今天");
});

test("today's habits use the task detail column, task-specific menu and independent selection", () => {
  const page = readFileSync(path.resolve(__dirname, "habit-page.js"), "utf8");
  const rows = page.slice(page.indexOf("function renderHabitTasks("), page.indexOf("module.exports"));
  assert.match(rows, /renderDetail\(ui, selected, view\.taskHabit, draw\)/);
  assert.match(rows, /dayMenu\(ui, item, ui\.now, event, "tasks"\)/);
  assert.match(rows, /view\.activeTaskDetailId = null/);
  assert.doesNotMatch(rows, /view\.section = "habits"/);
  assert.match(source, /renderHabitTasks\(listScroll, this, this\.habitUI\(\), board\)/);
});
