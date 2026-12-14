const { formatLocalDate } = require("./core");

function minutes(time) {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
}

function clock(value) {
  return [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, "0")).join(":");
}

function scheduleAt(schedule, minute) {
  const duration = schedule?.end ? minutes(schedule.end) - minutes(schedule.start) : 0;
  const start = Math.round(minute / 15) * 15;
  if (start < 0 || start + duration >= 1440) return null;
  return { ...schedule, start: clock(start), end: duration ? clock(start + duration) : "" };
}

function focusByDate(data) {
  const titles = new Map(data.tasks.map(task => [task.id, task.title]));
  const days = new Map();
  for (const session of data.focusSessions) {
    const date = new Date(session.startedAt);
    if (!Number.isFinite(date.getTime())) continue;
    const day = formatLocalDate(date);
    const start = date.getHours() * 60 + date.getMinutes();
    const elapsed = Math.round((Date.parse(session.endedAt) - date.getTime()) / 60000);
    const title = titles.get(session.taskId) || session.allocations?.[0]?.taskTitle || "自由专注";
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ session, title, start, end: Math.min(1440, start + (elapsed || session.actualMinutes || 1)) });
  }
  for (const entries of days.values()) entries.sort((a, b) => a.start - b.start);
  return days;
}

// A short entry still needs one readable line. Share width only within an overlapping group.
function timedEntries(tasks, sessions) {
  const entries = [...sessions];
  for (const task of tasks) {
    if (!task.schedule) continue;
    const start = minutes(task.schedule.start);
    entries.push({ task, start, end: task.schedule.end ? minutes(task.schedule.end) : start + 1 });
  }
  entries.sort((a, b) => a.start - b.start || b.end - a.end);
  let group = [], ends = [], until = 0;
  function finish() {
    for (const entry of group) entry.columns = ends.length;
    group = [];
    ends = [];
  }
  for (const entry of entries) {
    if (entry.start >= until) finish();
    const free = ends.findIndex(end => end <= entry.start);
    entry.column = free < 0 ? ends.length : free;
    const bottom = Math.max(entry.start + 20, entry.end);
    ends[entry.column] = bottom;
    until = Math.max(until, bottom);
    group.push(entry);
  }
  finish();
  return entries;
}

module.exports = { scheduleAt, clock, focusByDate, timedEntries };
