const DEFAULT_SLASH_COMMANDS = [
  { label: "切换列表/待办事项", insertText: "- [ ] " },
  { label: "插入分割线", insertText: "\n---\n" },
  { label: "添加删除线", insertText: "~~文本~~" }
];

const DEFAULT_SETTINGS = {
  defaultFocusMinutes: 25,
  weekStartsOn: "monday",
  showCompletedTasks: false,
  taskListPaneWidth: 540,
  taskNavPaneWidth: 320,
  collapsedTaskGroups: [],
  slashCommands: DEFAULT_SLASH_COMMANDS
};

function pad2(value) {
  return String(value).padStart(2, "0");
}

function formatLocalDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseLocalDate(value) {
  if (!value || typeof value !== "string") {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function addDays(date, days) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

function isToday(dateString, now = new Date()) {
  return dateString === formatLocalDate(now);
}

function daysBetween(start, end) {
  const startDate = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const endDate = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((endDate.getTime() - startDate.getTime()) / 86400000);
}

function isWithinNextDays(dateString, days, now = new Date()) {
  const date = parseLocalDate(dateString);
  if (!date) {
    return false;
  }
  const diff = daysBetween(now, date);
  return diff >= 0 && diff <= days;
}

function startOfWeek(date, weekStartsOn = "monday") {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = start.getDay();
  const offset = weekStartsOn === "sunday" ? day : (day + 6) % 7;
  start.setDate(start.getDate() - offset);
  return start;
}

function getWeekDays(date, weekStartsOn = "monday") {
  const start = startOfWeek(date, weekStartsOn);
  return Array.from({ length: 7 }, (_, index) => formatLocalDate(addDays(start, index)));
}

function getMonthGrid(year, monthIndex, weekStartsOn = "monday") {
  const firstOfMonth = new Date(year, monthIndex, 1);
  const lastOfMonth = new Date(year, monthIndex + 1, 0);
  const start = startOfWeek(firstOfMonth, weekStartsOn);
  const end = addDays(startOfWeek(lastOfMonth, weekStartsOn), 6);
  const cells = [];

  for (let cursor = new Date(start); cursor <= end; cursor = addDays(cursor, 1)) {
    cells.push({
      date: formatLocalDate(cursor),
      inMonth: cursor.getMonth() === monthIndex
    });
  }

  return cells;
}

const CHINESE_LUNAR_DAYS = [
  "",
  "初一",
  "初二",
  "初三",
  "初四",
  "初五",
  "初六",
  "初七",
  "初八",
  "初九",
  "初十",
  "十一",
  "十二",
  "十三",
  "十四",
  "十五",
  "十六",
  "十七",
  "十八",
  "十九",
  "二十",
  "廿一",
  "廿二",
  "廿三",
  "廿四",
  "廿五",
  "廿六",
  "廿七",
  "廿八",
  "廿九",
  "三十"
];

function createLunarFormatter() {
  if (typeof Intl === "undefined" || typeof Intl.DateTimeFormat !== "function") {
    return null;
  }
  try {
    return new Intl.DateTimeFormat("zh-CN-u-ca-chinese", { month: "long", day: "numeric" });
  } catch {
    return null;
  }
}

function lunarParts(dateString, formatter) {
  const date = parseLocalDate(dateString);
  if (!date || !formatter || typeof formatter.formatToParts !== "function") {
    return {};
  }

  const parts = formatter.formatToParts(date);
  let month = parts.find((part) => part.type === "month")?.value || "";
  let day = Number(parts.find((part) => part.type === "day")?.value);
  if (!Number.isInteger(day) || day < 1 || day >= CHINESE_LUNAR_DAYS.length) {
    return {};
  }
  // Some ICU versions place the 2027 lunar new year one day late.
  if (dateString >= "2027-02-06" && dateString < "2027-03-08") {
    month = "正月";
    day = daysBetween(new Date(2027, 1, 6), date) + 1;
  }
  return { month, day };
}

let lunarFormatter;
function formatLunarDay(dateString, formatter = (lunarFormatter ??= createLunarFormatter())) {
  const { month, day } = lunarParts(dateString, formatter);
  if (!day) return "";
  return day === 1 ? month : CHINESE_LUNAR_DAYS[day];
}

function createId(prefix) {
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}-${Date.now().toString(36)}-${random}`;
}

const normalizedSnapshots = new WeakSet();

function snapshot(data) {
  normalizedSnapshots.add(data);
  return data;
}

function editable(data) {
  return normalizedSnapshots.has(data) ? data : normalizeData(data);
}

function createEmptyData() {
  return snapshot({
    tasks: [],
    focusSessions: [],
    activeFocus: null,
    settings: cloneSettings(DEFAULT_SETTINGS)
  });
}

function normalizeSlashCommand(command) {
  if (!command || typeof command !== "object") {
    return null;
  }
  const label = typeof command.label === "string" ? command.label.trim() : "";
  const insertText = typeof command.insertText === "string" ? command.insertText : "";
  if (!label || !insertText) {
    return null;
  }
  return { label, insertText };
}

function normalizeSlashCommands(commands) {
  if (!Array.isArray(commands)) {
    return DEFAULT_SLASH_COMMANDS.map((command) => ({ ...command }));
  }
  const normalized = commands.map(normalizeSlashCommand).filter(Boolean);
  return normalized.length ? normalized : DEFAULT_SLASH_COMMANDS.map((command) => ({ ...command }));
}

function cloneSettings(settings) {
  return {
    ...settings,
    collapsedTaskGroups: Array.isArray(settings?.collapsedTaskGroups) ? [...settings.collapsedTaskGroups] : [],
    slashCommands: normalizeSlashCommands(settings?.slashCommands)
  };
}

function normalizeSettings(settings) {
  const next = cloneSettings(DEFAULT_SETTINGS);
  if (!settings || typeof settings !== "object") {
    return next;
  }
  if (Number.isFinite(settings.defaultFocusMinutes) && settings.defaultFocusMinutes > 0) {
    next.defaultFocusMinutes = Math.round(settings.defaultFocusMinutes);
  }
  if (settings.weekStartsOn === "sunday" || settings.weekStartsOn === "monday") {
    next.weekStartsOn = settings.weekStartsOn;
  }
  if (typeof settings.showCompletedTasks === "boolean") {
    next.showCompletedTasks = settings.showCompletedTasks;
  }
  if (Number.isFinite(settings.taskListPaneWidth)) {
    next.taskListPaneWidth = Math.min(760, Math.max(360, Math.round(settings.taskListPaneWidth)));
  }
  if (Number.isFinite(settings.taskNavPaneWidth)) {
    next.taskNavPaneWidth = Math.min(420, Math.max(240, Math.round(settings.taskNavPaneWidth)));
  }
  if (Array.isArray(settings.collapsedTaskGroups)) {
    next.collapsedTaskGroups = [...new Set(settings.collapsedTaskGroups.filter((key) => typeof key === "string" && key))];
  }
  if (Array.isArray(settings.slashCommands)) {
    next.slashCommands = normalizeSlashCommands(settings.slashCommands);
  }
  return next;
}

function normalizeSubtask(subtask) {
  if (!subtask || typeof subtask !== "object") {
    return null;
  }
  const title = typeof subtask.title === "string" ? subtask.title.trim() : "";
  if (!title) {
    return null;
  }
  return {
    id: typeof subtask.id === "string" && subtask.id ? subtask.id : createId("subtask"),
    title,
    completed: Boolean(subtask.completed)
  };
}

function normalizeAttachment(attachment) {
  if (!attachment || typeof attachment !== "object") {
    return null;
  }
  const name = typeof attachment.name === "string" ? attachment.name.trim() : "";
  if (!name) {
    return null;
  }
  return {
    id: typeof attachment.id === "string" && attachment.id ? attachment.id : createId("attachment"),
    name,
    path: typeof attachment.path === "string" ? attachment.path : "",
    mime: typeof attachment.mime === "string" ? attachment.mime : "",
    dataUrl: typeof attachment.dataUrl === "string" ? attachment.dataUrl : ""
  };
}

function scheduleFields(date, schedule) {
  const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!parseLocalDate(date) || !schedule || !clock.test(schedule.start)) return {};
  const end = schedule.end || "";
  if (end && (!clock.test(end) || end <= schedule.start)) return {};
  return { schedule: { start: schedule.start, end, zone: schedule.zone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    key: schedule.key || createId("schedule") } };
}

function normalizeTask(task) {
  if (!task || typeof task !== "object" || typeof task.title !== "string") {
    return null;
  }
  const now = new Date().toISOString();
  return {
    id: typeof task.id === "string" && task.id ? task.id : createId("task"),
    title: task.title.trim(),
    dueDate: typeof task.dueDate === "string" ? task.dueDate : null,
    ...scheduleFields(task.dueDate, task.schedule),
    completed: Boolean(task.completed),
    note: typeof task.note === "string" ? task.note : "",
    kind: task.kind === "note" ? "note" : "task",
    subtasks: Array.isArray(task.subtasks) ? task.subtasks.map(normalizeSubtask).filter(Boolean) : [],
    attachments: Array.isArray(task.attachments) ? task.attachments.map(normalizeAttachment).filter(Boolean) : [],
    ...(typeof task.checklistMode === "boolean" ? { checklistMode: task.checklistMode } : {}),
    ...(Number.isFinite(task.listRank) ? { listRank: task.listRank } : {}),
    ...(typeof task.listOrderAt === "string" ? { listOrderAt: task.listOrderAt } : {}),
    createdAt: typeof task.createdAt === "string" ? task.createdAt : now,
    updatedAt: typeof task.updatedAt === "string" ? task.updatedAt : now
  };
}

function focusAllocationFields(source) {
  if (!Array.isArray(source.allocations)) return {};
  const allocations = source.allocations.filter(part => part && Number.isSafeInteger(part.seconds) && part.seconds > 0)
    .map(part => ({ taskId: part.taskId || null, taskTitle: part.taskTitle || "自由专注", seconds: part.seconds }));
  return allocations.length ? { allocations } : {};
}

function normalizeFocusSession(session) {
  if (!session || typeof session !== "object") {
    return null;
  }
  if (typeof session.startedAt !== "string" || typeof session.endedAt !== "string") {
    return null;
  }
  return {
    id: typeof session.id === "string" && session.id ? session.id : createId("focus"),
    taskId: typeof session.taskId === "string" ? session.taskId : null,
    ...focusAllocationFields(session),
    ...(session.mode ? { mode: session.mode } : {}),
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    plannedMinutes: Number.isFinite(session.plannedMinutes) ? Math.max(1, Math.round(session.plannedMinutes)) : 25,
    actualMinutes: Number.isFinite(session.actualMinutes) ? Math.max(0, Math.round(session.actualMinutes)) : 0,
    completed: Boolean(session.completed)
  };
}

function isIsoDateString(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value));
}

function normalizeActiveFocus(activeFocus) {
  if (!activeFocus || typeof activeFocus !== "object") {
    return null;
  }

  const sessionId = typeof activeFocus.sessionId === "string" ? activeFocus.sessionId.trim() : "";
  if (!sessionId) {
    return null;
  }

  const mode = activeFocus.mode === "pomodoro" || activeFocus.mode === "stopwatch" ? activeFocus.mode : "";
  const status = activeFocus.status === "running" || activeFocus.status === "paused" ? activeFocus.status : "";
  if (!mode || !status) {
    return null;
  }

  if (!isIsoDateString(activeFocus.startedAt) || !isIsoDateString(activeFocus.updatedAt)) {
    return null;
  }

  if (!Number.isInteger(activeFocus.plannedSeconds) || activeFocus.plannedSeconds <= 0) {
    return null;
  }

  if (!Number.isInteger(activeFocus.pausedSeconds) || activeFocus.pausedSeconds < 0) {
    return null;
  }

  if (!Number.isInteger(activeFocus.revision) || activeFocus.revision <= 0) {
    return null;
  }

  let pausedAt = null;
  if (status === "paused") {
    if (!isIsoDateString(activeFocus.pausedAt)) {
      return null;
    }
    pausedAt = activeFocus.pausedAt;
  } else if (activeFocus.pausedAt != null) {
    return null;
  }

  return {
    sessionId,
    mode,
    status,
    taskId: typeof activeFocus.taskId === "string" && activeFocus.taskId ? activeFocus.taskId : null,
    taskTitle: typeof activeFocus.taskTitle === "string" && activeFocus.taskTitle.trim()
      ? activeFocus.taskTitle.trim()
      : "自由专注",
    ...focusAllocationFields(activeFocus),
    startedAt: activeFocus.startedAt,
    pausedAt,
    pausedSeconds: activeFocus.pausedSeconds,
    plannedSeconds: activeFocus.plannedSeconds,
    revision: activeFocus.revision,
    updatedAt: activeFocus.updatedAt
  };
}

// Updates share untouched records. Imports and cold loads still validate every row.
function normalizeData(raw, previous) {
  const source = raw && typeof raw === "object" ? raw : {};
  function rows(key, normalize) {
    const input = source[key];
    if (!Array.isArray(input)) return [];
    const before = previous?.[key];
    if (input === before) return input;
    return input.map((row, i) => row && row === before?.[i] ? row : normalize(row)).filter(Boolean);
  }
  return snapshot({
    tasks: rows("tasks", normalizeTask),
    focusSessions: rows("focusSessions", normalizeFocusSession),
    activeFocus: normalizeActiveFocus(source.activeFocus),
    settings: normalizeSettings(source.settings)
  });
}

function createTask(data, input) {
  data = editable(data);
  const title = typeof input?.title === "string" ? input.title.trim() : "";
  if (!title) {
    throw new Error("Task title is required");
  }
  const now = input?.now instanceof Date ? input.now.toISOString() : new Date().toISOString();
  const next = { ...data, tasks: data.tasks.slice() };
  const task = {
    id: createId("task"),
    title,
    dueDate: typeof input.dueDate === "string" ? input.dueDate : null,
    ...scheduleFields(input.dueDate, input.schedule),
    completed: false,
    ...(typeof input.checklistMode === "boolean" ? { checklistMode: input.checklistMode } : {}),
    note: typeof input.note === "string" ? input.note : "",
    kind: input.kind === "note" ? "note" : "task",
    subtasks: Array.isArray(input.subtasks) ? input.subtasks.map(normalizeSubtask).filter(Boolean) : [],
    attachments: Array.isArray(input.attachments) ? input.attachments.map(normalizeAttachment).filter(Boolean) : [],
    createdAt: now,
    updatedAt: now
  };
  const anchor = input.afterTaskId && next.tasks.find(item => item.id === input.afterTaskId);
  if (anchor) {
    if (Number.isFinite(anchor.listRank)) task.listRank = anchor.listRank;
    task.listOrderAt = anchor.listOrderAt || anchor.createdAt;
    next.tasks.splice(next.tasks.indexOf(anchor) + 1, 0, task);
  } else {
    next.tasks.push(task);
  }
  return snapshot(next);
}

function updateTask(data, taskId, changes) {
  data = editable(data);
  const next = { ...data, tasks: data.tasks.slice() };
  const index = next.tasks.findIndex((task) => task.id === taskId);
  if (index === -1) {
    return snapshot(next);
  }
  const title = Object.hasOwn(changes, "title") ? String(changes.title).trim() : next.tasks[index].title;
  if (!title) {
    throw new Error("Task title is required");
  }
  const previous = next.tasks[index];
  next.tasks[index] = {
    ...previous,
    ...(typeof changes.checklistMode === "boolean" ? { checklistMode: changes.checklistMode } : {}),
    title,
    dueDate: Object.hasOwn(changes, "dueDate") ? changes.dueDate || null : next.tasks[index].dueDate,
    note: Object.hasOwn(changes, "note") ? String(changes.note || "") : next.tasks[index].note,
    kind: Object.hasOwn(changes, "kind") ? (changes.kind === "note" ? "note" : "task") : next.tasks[index].kind,
    subtasks: Object.hasOwn(changes, "subtasks") && Array.isArray(changes.subtasks)
      ? changes.subtasks.map(normalizeSubtask).filter(Boolean)
      : next.tasks[index].subtasks,
    attachments: Object.hasOwn(changes, "attachments") && Array.isArray(changes.attachments)
      ? changes.attachments.map(normalizeAttachment).filter(Boolean)
      : next.tasks[index].attachments
  };
  const edited = next.tasks[index];
  if (edited.dueDate !== data.tasks[index].dueDate) delete edited.listRank;
  if (Object.hasOwn(changes, "schedule") || !edited.dueDate) {
    const { schedule } = scheduleFields(edited.dueDate, changes.schedule);
    if (schedule) edited.schedule = schedule;
    else delete edited.schedule;
  }
  if (JSON.stringify(previous) !== JSON.stringify(edited)) edited.updatedAt = new Date().toISOString();
  return snapshot(next);
}

function completeTask(data, taskId, completed = true) {
  data = editable(data);
  const next = { ...data, tasks: data.tasks.slice() };
  const index = next.tasks.findIndex(item => item.id === taskId);
  if (index >= 0 && next.tasks[index].completed !== Boolean(completed)) {
    const task = next.tasks[index] = { ...next.tasks[index] };
    if (task.completed && !completed && task.schedule) task.schedule = { ...task.schedule, key: createId("schedule") };
    delete task.listRank;
    task.completed = Boolean(completed);
    task.updatedAt = new Date().toISOString();
  }
  return snapshot(next);
}

function deleteTask(data, taskId) {
  data = editable(data);
  const next = { ...data, tasks: data.tasks.filter(task => task.id !== taskId) };
  next.focusSessions = data.focusSessions.map((session) => (
    session.taskId === taskId ? { ...session, taskId: null } : session
  ));
  return snapshot(next);
}

// Default positions occupy one day per due date, with creation order inside that day.
function listRank(task) {
  if (Number.isFinite(task.listRank)) return task.listRank;
  const day = Date.parse(task.dueDate || "9999-12-31") / 86400000;
  const created = Date.parse(task.listOrderAt || task.createdAt);
  return (day || 0) + (created || 0) / 1e13;
}

function moveTask(data, id, ids, index, dueDate) {
  const source = data.tasks.find(item => item.id === id);
  if (!source || !ids.length || index < 0 || index > ids.length - Number(ids.includes(id))) return data;
  const next = updateTask(data, id, { dueDate: dueDate || source.dueDate });
  const tasks = new Map(next.tasks.map(task => [task.id, task]));
  const moved = tasks.get(id);
  const group = ids.filter(other => other !== id).map(other => tasks.get(other));
  if (group.some(item => !item || item.completed !== source.completed)) return data;
  const left = index > 0 ? listRank(group[index - 1]) : null;
  const right = index < group.length ? listRank(group[index]) : null;
  if (left == null) moved.listRank = (right ?? listRank(moved)) - 0.0001;
  else if (right == null) moved.listRank = left + 0.0001;
  else {
    moved.listRank = (left + right) / 2;
    // Inline additions can share an anchor. Split ties only when the gap is exhausted.
    if (moved.listRank <= left || moved.listRank >= right) {
      let first = index - 1;
      while (first > 0 && listRank(group[first - 1]) === left) first--;
      const lower = first ? listRank(group[first - 1]) : left - 1;
      const step = (right - lower) / (index - first + 2);
      const ranks = new Map(group.slice(first, index).map((task, i) => [task, lower + step * (i + 1)]));
      next.tasks = next.tasks.map(task => ranks.has(task) ? { ...task, listRank: ranks.get(task) } : task);
      moved.listRank = lower + step * (index - first + 1);
    }
  }
  if (moved.listRank !== source.listRank) moved.updatedAt = new Date().toISOString();
  return next;
}

function sortTasks(tasks) {
  return [...tasks].sort((a, b) => {
    if (Number.isFinite(a.listRank) || Number.isFinite(b.listRank)) return listRank(a) - listRank(b);
    const dateA = a.dueDate || "9999-12-31";
    const dateB = b.dueDate || "9999-12-31";
    if (dateA !== dateB) {
      return dateA.localeCompare(dateB);
    }
    return (a.listOrderAt || a.createdAt).localeCompare(b.listOrderAt || b.createdAt);
  });
}

function incompleteTasks(tasks) {
  return tasks.filter((task) => !task.completed);
}

function getTodayTasks(tasks, now = new Date()) {
  const today = formatLocalDate(now);
  return sortTasks(incompleteTasks(tasks).filter((task) => task.dueDate && task.dueDate <= today));
}

function getNextDaysTasks(tasks, days, now = new Date()) {
  return sortTasks(incompleteTasks(tasks).filter((task) => isWithinNextDays(task.dueDate, days, now)));
}

function groupInboxTasks(tasks, now = new Date()) {
  const today = formatLocalDate(now);
  const tomorrow = formatLocalDate(addDays(now, 1));
  const weekEnd = formatLocalDate(addDays(now, 7));
  const groups = {
    overdue: [],
    today: [],
    tomorrow: [],
    next7: [],
    future: [],
    noDate: []
  };

  for (const task of sortTasks(incompleteTasks(tasks))) {
    if (!task.dueDate) {
      groups.noDate.push(task);
    } else if (task.dueDate < today) {
      groups.overdue.push(task);
    } else if (task.dueDate === today) {
      groups.today.push(task);
    } else if (task.dueDate === tomorrow) {
      groups.tomorrow.push(task);
    } else if (task.dueDate <= weekEnd) {
      groups.next7.push(task);
    } else {
      groups.future.push(task);
    }
  }

  return groups;
}

function focusMonthDetails(data, year, month) {
  const titles = new Map(data.tasks.map(task => [task.id, task.title]));
  const days = new Map();
  for (const session of data.focusSessions) {
    const start = new Date(session.startedAt);
    if (session.mode === "break" || start.getFullYear() !== year || start.getMonth() !== month) continue;
    const date = formatLocalDate(start);
    const parts = session.allocations?.map(part => part.taskTitle || titles.get(part.taskId) || "自由专注");
    const title = parts?.length ? [...new Set(parts)].join("、")
      : session.taskId ? titles.get(session.taskId) || "已删除待办" : "自由专注";
    if (!days.has(date)) days.set(date, []);
    days.get(date).push({ title, time: pad2(start.getHours()) + ":" + pad2(start.getMinutes()), minutes: session.actualMinutes });
  }
  for (const entries of days.values()) entries.sort((a, b) => a.time.localeCompare(b.time));
  return days;
}

function focusOverview(sessions, now = new Date()) {
  const today = formatLocalDate(now);
  const first = formatLocalDate(addDays(now, -6));
  const { byDate } = countPomodoros(sessions);
  let weekCount = 0;
  let todayMinutes = 0;
  let weekMinutes = 0;
  for (const [date, count] of byDate) {
    if (date >= first && date <= today) weekCount += count;
  }
  // History attributes time to the start day, and tomatoes to the completion day.
  for (const session of sessions) {
    const date = formatLocalDate(new Date(session.startedAt));
    if (date === today) todayMinutes += session.actualMinutes;
    if (date >= first && date <= today) weekMinutes += session.actualMinutes;
  }
  return { byDate, todayCount: byDate.get(today) || 0, todayMinutes, weekCount, weekMinutes };
}

function createFocusSession(data, input) {
  data = editable(data);
  const next = { ...data, focusSessions: data.focusSessions.slice() };
  next.focusSessions.push({
    id: createId("focus"),
    taskId: typeof input.taskId === "string" ? input.taskId : null,
    ...focusAllocationFields(input),
    ...(input.mode ? { mode: input.mode } : {}),
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    plannedMinutes: Math.max(1, Math.round(input.plannedMinutes)),
    actualMinutes: Math.max(0, Math.round(input.actualMinutes)),
    completed: Boolean(input.completed)
  });
  return snapshot(next);
}

function focusTaskId(session) {
  return session.taskId || session.allocations?.find(part => part.taskId)?.taskId;
}

function pomodoroDate(session) {
  // Older records only set completed when the countdown reached zero.
  if (!session.completed || (session.mode && session.mode !== "pomodoro")) return null;
  const end = new Date(session.endedAt);
  return Number.isFinite(end.getTime()) ? formatLocalDate(end) : null;
}

function countPomodoros(sessions, tasks = []) {
  const dueDates = new Map(tasks.map(task => [task.id, task.dueDate]));
  const byScheduledTask = new Map();
  const byDate = new Map();
  let total = 0;
  for (const session of sessions) {
    const date = pomodoroDate(session);
    if (!date) continue;
    byDate.set(date, (byDate.get(date) || 0) + 1);
    const taskId = focusTaskId(session);
    if (taskId && dueDates.get(taskId) === date) {
      byScheduledTask.set(taskId, (byScheduledTask.get(taskId) || 0) + 1);
    }
    total++;
  }
  return { byDate, byScheduledTask, total };
}

function updateSettings(data, changes) {
  data = editable(data);
  const next = { ...data };
  next.settings = normalizeSettings({ ...next.settings, ...changes });
  return snapshot(next);
}

module.exports = {
  DEFAULT_SETTINGS,
  formatLocalDate,
  parseLocalDate,
  addDays,
  daysBetween,
  isToday,
  isWithinNextDays,
  startOfWeek,
  getWeekDays,
  getMonthGrid,
  formatLunarDay,
  lunarParts,
  createLunarFormatter,
  createEmptyData,
  normalizeData,
  normalizeTask,
  createTask,
  updateTask,
  completeTask,
  deleteTask,
  moveTask,
  sortTasks,
  focusOverview,
  focusMonthDetails,
  getTodayTasks,
  getNextDaysTasks,
  groupInboxTasks,
  createFocusSession,
  focusTaskId,
  pomodoroDate,
  countPomodoros,
  updateSettings
};
