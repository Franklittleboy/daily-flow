const assert = require("node:assert/strict");
const test = require("node:test");

const {
  createEmptyData,
  normalizeData,
  createTask,
  updateTask,
  completeTask,
  deleteTask,
  createFocusSession,
  getTodayTasks,
  getNextDaysTasks,
  groupInboxTasks,
  updateSettings
} = require("./core");

test("normalizeData fills missing data with safe defaults", () => {
  const data = normalizeData({ settings: { defaultFocusMinutes: 45 } });

  assert.deepEqual(data.tasks, []);
  assert.deepEqual(data.focusSessions, []);
  assert.equal(data.settings.defaultFocusMinutes, 45);
  assert.equal(data.settings.weekStartsOn, "monday");
  assert.equal(data.settings.showCompletedTasks, false);
  assert.equal(data.settings.taskListPaneWidth, 540);
  assert.equal(data.settings.taskNavPaneWidth, 320);
  assert.deepEqual(data.settings.collapsedTaskGroups, []);
  assert.deepEqual(data.settings.slashCommands, [
    { label: "切换列表/待办事项", insertText: "- [ ] " },
    { label: "插入分割线", insertText: "\n---\n" },
    { label: "添加删除线", insertText: "~~文本~~" }
  ]);
});

test("settings preserve the persisted task detail split width", () => {
  const data = updateSettings(createEmptyData(), { taskListPaneWidth: 680, taskNavPaneWidth: 280 });
  assert.equal(data.settings.taskListPaneWidth, 680);
  assert.equal(data.settings.taskNavPaneWidth, 280);

  assert.equal(normalizeData({ settings: { taskListPaneWidth: 200 } }).settings.taskListPaneWidth, 360);
  assert.equal(normalizeData({ settings: { taskListPaneWidth: 900 } }).settings.taskListPaneWidth, 760);
  assert.equal(normalizeData({ settings: { taskNavPaneWidth: 120 } }).settings.taskNavPaneWidth, 240);
  assert.equal(normalizeData({ settings: { taskNavPaneWidth: 520 } }).settings.taskNavPaneWidth, 420);
});

test("empty slash command settings fall back to DailyFlow defaults", () => {
  assert.deepEqual(normalizeData({ settings: { slashCommands: [] } }).settings.slashCommands, [
    { label: "切换列表/待办事项", insertText: "- [ ] " },
    { label: "插入分割线", insertText: "\n---\n" },
    { label: "添加删除线", insertText: "~~文本~~" }
  ]);
});

test("legacy desktop settings are discarded on load while timer preferences survive", () => {
  const data = normalizeData({ settings: { defaultFocusMinutes: 45, focusCompanionEnabled: true, focusCompanionToken: "obsolete" } });
  assert.equal(data.activeFocus, null);
  assert.equal(data.settings.defaultFocusMinutes, 45);
  assert.ok(!("focusCompanionEnabled" in data.settings));
  assert.ok(!("focusCompanionToken" in data.settings));
});

test("normalizeData preserves a valid active focus snapshot", () => {
  const data = normalizeData({
    activeFocus: {
      sessionId: "focus-active-1",
      mode: "pomodoro",
      status: "paused",
      taskId: null,
      taskTitle: "自由专注",
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: "2026-06-20T01:10:00.000Z",
      pausedSeconds: 12,
      plannedSeconds: 1500,
      revision: 2,
      updatedAt: "2026-06-20T01:10:00.000Z"
    }
  });

  assert.equal(data.activeFocus.sessionId, "focus-active-1");
  assert.equal(data.activeFocus.status, "paused");
  assert.equal(data.activeFocus.plannedSeconds, 1500);
});

test("createTask adds a dated incomplete task", () => {
  const data = createEmptyData();
  const result = createTask(data, {
    title: "Plan review",
    dueDate: "2026-06-12",
    note: "Read the checklist",
    now: new Date(2026, 5, 12, 9, 30)
  });

  assert.equal(result.tasks.length, 1);
  assert.equal(result.tasks[0].title, "Plan review");
  assert.equal(result.tasks[0].dueDate, "2026-06-12");
  assert.equal(result.tasks[0].completed, false);
  assert.equal(result.tasks[0].note, "Read the checklist");
});

test("tasks preserve subtasks, attachments, and note mode", () => {
  let data = createTask(createEmptyData(), {
    title: "Plan review",
    dueDate: "2026-06-12",
    note: "Read the checklist",
    subtasks: [{ title: "Confirm scope" }],
    attachments: [{ name: "brief.pdf", path: "/tmp/brief.pdf" }]
  });

  const taskId = data.tasks[0].id;
  assert.equal(data.tasks[0].subtasks.length, 1);
  assert.equal(data.tasks[0].subtasks[0].title, "Confirm scope");
  assert.equal(data.tasks[0].subtasks[0].completed, false);
  assert.equal(data.tasks[0].attachments[0].name, "brief.pdf");
  assert.equal(data.tasks[0].kind, "task");

  data = updateTask(data, taskId, {
    kind: "note",
    note: "记录你的想法",
    subtasks: [{ id: data.tasks[0].subtasks[0].id, title: "Confirm scope", completed: true }],
    attachments: [
      { name: "brief.pdf", path: "/tmp/brief.pdf" },
      { name: "report.png", path: "report.png", mime: "image/png", dataUrl: "data:image/png;base64,abc123" }
    ]
  });

  const updated = data.tasks[0];
  assert.equal(updated.kind, "note");
  assert.equal(updated.subtasks[0].completed, true);
  assert.equal(updated.attachments.length, 2);
  assert.equal(updated.attachments[1].mime, "image/png");
  assert.equal(updated.attachments[1].dataUrl, "data:image/png;base64,abc123");
});

test("updateTask can switch notes back to tasks without dropping content", () => {
  let data = createTask(createEmptyData(), {
    title: "Checklist",
    kind: "note",
    note: "Line 1\nLine 2",
    subtasks: [{ title: "Existing subtask", completed: true }]
  });
  const taskId = data.tasks[0].id;

  data = updateTask(data, taskId, { kind: "task" });

  assert.equal(data.tasks[0].kind, "task");
  assert.equal(data.tasks[0].note, "Line 1\nLine 2");
  assert.equal(data.tasks[0].subtasks.length, 1);
  assert.equal(data.tasks[0].subtasks[0].title, "Existing subtask");
  assert.equal(data.tasks[0].subtasks[0].completed, true);

  data = updateTask(data, taskId, { kind: "note" });

  assert.equal(data.tasks[0].kind, "note");
  assert.equal(data.tasks[0].note, "Line 1\nLine 2");
  assert.equal(data.tasks[0].subtasks[0].title, "Existing subtask");
});

test("checklist mode survives reopening without rewriting task content", () => {
  let data = createTask(createEmptyData(), {
    title: "Review",
    note: "Keep this description",
    checklistMode: true,
    subtasks: [{ id: "existing", title: "Review draft", completed: true }]
  });
  const { id, subtasks } = data.tasks[0];

  assert.equal(normalizeData(data).tasks[0].checklistMode, true);
  data = updateTask(data, id, { checklistMode: false });
  data = updateTask(data, id, { note: "Updated description" });

  const saved = normalizeData(data).tasks[0];
  assert.equal(saved.checklistMode, false);
  assert.equal(saved.note, "Updated description");
  assert.deepEqual(saved.subtasks, subtasks);
  assert.equal(normalizeData({ tasks: [{ title: "Older task", subtasks }] }).tasks[0].checklistMode, undefined);
});

test("createTask rejects an empty title", () => {
  assert.throws(() => createTask(createEmptyData(), { title: "   " }), /Task title is required/);
});

test("update, complete, and delete task mutate by id without touching unrelated tasks", () => {
  let data = createEmptyData();
  data = createTask(data, { title: "First", dueDate: "2026-06-12" });
  data = createTask(data, { title: "Second", dueDate: null });

  const firstId = data.tasks[0].id;
  const secondId = data.tasks[1].id;

  data = updateTask(data, firstId, { title: "Updated", dueDate: "2026-06-13", note: "New note" });
  assert.equal(data.tasks.find((task) => task.id === firstId).title, "Updated");
  assert.equal(data.tasks.find((task) => task.id === secondId).title, "Second");

  data = completeTask(data, firstId, true);
  assert.equal(data.tasks.find((task) => task.id === firstId).completed, true);

  data = deleteTask(data, firstId);
  assert.equal(data.tasks.some((task) => task.id === firstId), false);
  assert.equal(data.tasks.some((task) => task.id === secondId), true);
});

test("task selectors return today, next days, and inbox groups", () => {
  const now = new Date(2026, 5, 12, 9, 30);
  let data = createEmptyData();
  data = createTask(data, { title: "Overdue", dueDate: "2026-06-11" });
  data = createTask(data, { title: "Today", dueDate: "2026-06-12" });
  data = createTask(data, { title: "Future", dueDate: "2026-06-15" });
  data = createTask(data, { title: "No date", dueDate: null });
  data = createTask(data, { title: "Far future", dueDate: "2026-06-30" });
  data = completeTask(data, data.tasks[4].id, true);

  assert.deepEqual(getTodayTasks(data.tasks, now).map((task) => task.title), ["Overdue", "Today"]);
  assert.deepEqual(getNextDaysTasks(data.tasks, 7, now).map((task) => task.title), ["Today", "Future"]);

  const groups = groupInboxTasks(data.tasks, now);
  assert.deepEqual(groups.overdue.map((task) => task.title), ["Overdue"]);
  assert.deepEqual(groups.today.map((task) => task.title), ["Today"]);
  assert.deepEqual(groups.next7.map((task) => task.title), ["Future"]);
  assert.deepEqual(groups.future, []);
  assert.deepEqual(groups.noDate.map((task) => task.title), ["No date"]);
});

test("createFocusSession stores linked and unlinked focus records", () => {
  let data = createEmptyData();
  data = createTask(data, { title: "Deep work", dueDate: "2026-06-12" });

  data = createFocusSession(data, {
    taskId: data.tasks[0].id,
    startedAt: "2026-06-12T09:00:00.000Z",
    endedAt: "2026-06-12T09:25:00.000Z",
    plannedMinutes: 25,
    actualMinutes: 25,
    completed: true
  });

  data = createFocusSession(data, {
    taskId: null,
    startedAt: "2026-06-12T10:00:00.000Z",
    endedAt: "2026-06-12T10:10:00.000Z",
    plannedMinutes: 25,
    actualMinutes: 10,
    completed: false
  });

  assert.equal(data.focusSessions.length, 2);
  assert.equal(data.focusSessions[0].taskId, data.tasks[0].id);
  assert.equal(data.focusSessions[1].taskId, null);
});

test("updateSettings merges supported settings", () => {
  const data = updateSettings(createEmptyData(), {
    defaultFocusMinutes: 45,
    weekStartsOn: "sunday",
    showCompletedTasks: true,
    collapsedTaskGroups: ["today:overdue", "inbox:noDate"],
    slashCommands: [
      { label: "引用", insertText: "> " },
      { label: "空命令", insertText: "" },
      { label: "删除线", insertText: "~~文本~~" }
    ]
  });

  assert.deepEqual(data.settings, {
    defaultFocusMinutes: 45,
    weekStartsOn: "sunday",
    showCompletedTasks: true,
    taskListPaneWidth: 540,
    taskNavPaneWidth: 320,
    collapsedTaskGroups: ["today:overdue", "inbox:noDate"],
    slashCommands: [
      { label: "引用", insertText: "> " },
      { label: "删除线", insertText: "~~文本~~" }
    ]
  });
});

test("consecutive inline tasks keep their position after reload without changing creation dates", () => {
  let data = createEmptyData();
  const add = (title, day, afterTaskId) => {
    data = createTask(data, { title, afterTaskId, now: new Date(Date.UTC(2026, 11, day)) });
    return data.tasks.find(task => task.title === title).id;
  };
  const first = add("原任务", 1);
  add("后一项", 2);
  const second = add("新任务", 3, first);
  add("再新增", 4, second);
  const tasks = groupInboxTasks(normalizeData(data).tasks).noDate;
  assert.deepEqual(tasks.map(task => task.title), ["原任务", "新任务", "再新增", "后一项"]);
  assert.equal(tasks[1].createdAt, "2026-12-03T00:00:00.000Z");
});

test("edits share immutable history and do not mutate the previous schedule or tied ranks", () => {
  const core = require("./core");
  const data = core.normalizeData({ tasks: [{ title: "A", id: "a", completed: true, dueDate: "2026-01-01",
    schedule: { key: "old", start: "09:00" } }, { title: "B", id: "b" }] });
  const reopened = core.completeTask(data, "a", false);
  assert.equal(data.tasks[0].schedule.key, "old");
  assert.notEqual(reopened.tasks[0].schedule.key, "old");
  const edit = core.normalizeData(core.updateTask(reopened, "a", { note: "abc" }), reopened);
  assert.equal(edit.focusSessions, data.focusSessions);
  assert.equal(edit.tasks[1], data.tasks[1]);
  const tied = core.normalizeData({ tasks: ["a", "b", "c"].map(id => ({ id, title: id, listRank: 1 })) });
  const moved = core.moveTask(tied, "c", ["a", "b"], 1);
  assert.equal(tied.tasks[0].listRank, 1);
  assert.ok(moved.tasks[0].listRank < moved.tasks[2].listRank);
});
