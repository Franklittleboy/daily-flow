const { addDays, daysBetween, formatLocalDate: key, parseLocalDate: date, startOfWeek } = require("./core");

const groups = ["上午", "下午", "晚上", "其他"];
const weekdays = ["日", "一", "二", "三", "四", "五", "六"];
const today = () => key(new Date());
const shift = (day, delta) => key(addDays(date(day), delta));
const rounded = n => Number(n.toFixed(6));

function newHabit(start = today()) {
  return {
    id: crypto.randomUUID(), name: "", icon: "smile", color: "#98e589", group: "其他",
    start, frequency: "days", days: [1, 2, 3, 4, 5, 6, 0], weekly: 2, interval: 2,
    mode: "once", goal: 1, step: 1, unit: "次", duration: 0, reminders: [],
    autoLog: false, style: "check", order: Date.now()
  };
}

function validDate(value) {
  return date(value) && key(date(value)) === value;
}

function validate(h) {
  if (!h || !/^[a-zA-Z0-9-]+$/.test(h.id) || typeof h.name !== "string" || !h.name.trim()) throw Error("请填写习惯名称");
  if (h.motto !== undefined && typeof h.motto !== "string") throw Error("请检查完成寄语");
  if (!validDate(h.start)) throw Error("请选择有效的开始日期");
  if (!["days", "weekly", "interval"].includes(h.frequency) || !Array.isArray(h.days) ||
      !h.days.length || !h.days.every(n => Number.isInteger(n) && n >= 0 && n <= 6) ||
      !Number.isInteger(h.weekly) || h.weekly < 1 || h.weekly > 7 ||
      !Number.isInteger(h.interval) || h.interval < 1) throw Error("请检查打卡频率，至少选择一天");
  if (!Number.isInteger(h.duration) || h.duration < 0) throw Error("请检查坚持天数");
  if (!["once", "auto", "manual", "all"].includes(h.mode) || ![h.goal, h.step].every(n => Number.isFinite(n) && n > 0) ||
      typeof h.unit !== "string" || !h.unit.trim()) throw Error("请输入大于零的目标和每次记录量，并填写单位");
  if (!Array.isArray(h.reminders) || !h.reminders.every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw Error("请检查提醒时间");
  if (!groups.includes(h.group) || typeof h.icon !== "string" || !/^#[0-9a-f]{6}$/i.test(h.color)) throw Error("请检查分组和图标");
}

function scheduled(h, day) {
  if (day < h.start || (h.archived && day > h.archived)) return false;
  if (h.frequency === "interval") return daysBetween(date(h.start), date(day)) % h.interval === 0;
  return h.frequency === "weekly" || h.days.includes(date(day).getDay());
}

function checked(record) {
  return record?.status === "done";
}

function progress(h, record, action, amount) {
  const next = { ...record };
  if (action === "reset") {
    delete next.status;
    delete next.amount;
  } else if (action === "skip" || action === "miss") {
    next.status = action;
    next.amount = 0;
  } else {
    const increment = action === "add" && h.mode === "auto" ? h.step : amount;
    if ((action === "manual" || (action === "add" && h.mode === "manual")) &&
        (!Number.isFinite(increment) || increment <= 0)) throw Error("请输入大于零的完成量");
    const total = action === "set" ? amount : action === "add" && ["once", "all"].includes(h.mode)
      ? h.goal : rounded((record?.amount || 0) + increment);
    if (!Number.isFinite(total) || total <= 0) throw Error("请输入大于零的完成量");
    next.amount = total;
    next.status = total >= h.goal ? "done" : "partial";
  }
  return next;
}

// Keep the completion state of past entries even after a goal is changed.
function summary(h, records, now = today(), weekStart = "monday") {
  const days = Object.keys(records).filter(d => d <= now).sort();
  const done = days.filter(d => checked(records[d]));
  const end = h.duration ? done[h.duration - 1] : undefined;
  const until = h.archived && h.archived < now ? h.archived : now;
  const week = d => key(startOfWeek(date(d), weekStart));
  const weekly = new Map();
  if (h.frequency === "weekly") {
    for (const d of done) weekly.set(week(d), (weekly.get(week(d)) || 0) + 1);
  }
  function due(day) {
    if (records[day]?.status) return true;
    return scheduled(h, day) && (!end || day <= end) &&
      (h.frequency !== "weekly" || (weekly.get(week(day)) || 0) < h.weekly);
  }
  let streak = 0, longest = 0;
  const last = end || until;
  // A pending day (or week) does not interrupt the streak until it ends.
  if (h.frequency === "weekly") {
    for (let d = week(h.start); d <= last; d = shift(d, 7)) {
      const count = weekly.get(d) || 0;
      if (count >= h.weekly || shift(d, 6) >= last) streak += count;
      else streak = 0;
      longest = Math.max(streak, longest);
    }
  } else if (done.length) {
    for (let d = done[0]; d <= last; d = shift(d, 1)) {
      if (checked(records[d])) streak++;
      else if (scheduled(h, d) && records[d]?.status !== "skip" && (d < now || records[d]?.status === "miss")) streak = 0;
      longest = Math.max(streak, longest);
    }
  }
  function monthStats(month) {
    const first = month + "-01";
    const through = key(new Date(date(first).getFullYear(), date(first).getMonth() + 1, 0));
    const inMonth = d => d.startsWith(month);
    const count = done.filter(inMonth).length;
    let planned = 0;
    const weeks = new Map();
    for (let d = first; d <= through; d = shift(d, 1)) {
      if (!scheduled(h, d) || records[d]?.status === "skip") continue;
      if (h.frequency === "weekly") weeks.set(week(d), (weeks.get(week(d)) || 0) + 1);
      else planned++;
    }
    for (const n of weeks.values()) planned += Math.min(n, h.weekly);
    if (h.duration) planned = Math.min(planned, Math.max(0, h.duration - done.filter(d => d < first).length));
    const sum = dates => rounded(dates.reduce((a, d) => a + (records[d].amount || 0), 0));
    return { count, total: done.length, rate: planned ? Math.min(100, Math.round(count * 100 / planned)) : 0,
      amount: sum(days.filter(inMonth)), all: sum(days), streak, longest };
  }
  return { due, end, total: done.length, streak, longest, monthStats };
}

function reminders(items, instant, seen, weekStart) {
  const day = key(instant);
  const time = instant.toTimeString().slice(0, 5);
  const names = [];
  for (const { habit, records } of items) {
    const id = habit.id + ":" + time;
    if (habit.archived || !habit.reminders.includes(time) || seen.get(id) === day ||
        ["done", "skip", "miss"].includes(records[day]?.status) || !summary(habit, records, day, weekStart).due(day)) continue;
    seen.set(id, day);
    names.push(habit.name);
  }
  return names;
}

module.exports = { groups, weekdays, newHabit, today, shift, validDate, validate, checked, progress, summary, reminders };
