const { validDate, validate, today, summary, progress } = require("./habits");
const { mergeDay, newEntry, validateMerge } = require("./habit-merge");

const folder = "DailyFlow/Habits";
const pattern = /^DailyFlow\/Habits\/([a-zA-Z0-9-]+)(?:\/(\d{4}-\d{2}(?:-\d{2})?))?\.json$/;
const monthlyFolder = folder + "/Monthly";
const deviceMonth = /^DailyFlow\/Habits\/Monthly\/(\d{4}-(?:0[1-9]|1[0-2]))-([a-f0-9-]{36})\.json$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function sameDay(a, b) {
  return a === b || (a && b && a.amount === b.amount && a.status === b.status &&
    a.note === b.note && a.mood === b.mood);
}

function validateDay(day, data) {
  if (!validDate(day) || !data || typeof data !== "object" || Array.isArray(data) ||
      (data.status && !["done", "partial", "skip", "miss"].includes(data.status)) ||
      (data.amount !== undefined && (!Number.isFinite(data.amount) || data.amount < 0)) ||
      (data.mood !== undefined && typeof data.mood !== "string") ||
      (data.note !== undefined && typeof data.note !== "string")) throw Error("打卡记录格式错误");
}

function parse(path, text) {
  const [, id, day] = pattern.exec(path);
  const data = JSON.parse(text);
  if (day?.length === 7) {
    if (data?.version !== 1 || data.id !== id || !data.days || typeof data.days !== "object" ||
        Array.isArray(data.days)) throw Error("习惯月度记录格式错误");
    for (const [key, value] of Object.entries(data.days)) {
      if (!key.startsWith(day + "-")) throw Error("打卡月份不匹配");
      validateDay(key, value);
    }
  } else if (day) {
    validateDay(day, data);
  } else {
    validate(data);
    if (data.id !== id) throw Error("习惯编号和文件名不一致");
  }
  return data;
}

function parseDeviceMonth(path, text) {
  const data = JSON.parse(text);
  if (data?.version !== 1 || data.month !== deviceMonth.exec(path)?.[1] ||
      !data.entries || typeof data.entries !== "object" || Array.isArray(data.entries)) {
    throw Error("习惯设备月度记录格式错误");
  }
  for (const [key, entry] of Object.entries(data.entries)) {
    const day = /^[a-zA-Z0-9-]+\/(\d{4}-\d{2}-\d{2})$/.exec(key)?.[1];
    if (!day?.startsWith(data.month + "-") || !Number.isSafeInteger(entry?.revision) ||
        entry.revision <= 0 || !Number.isSafeInteger(entry.time)) throw Error("习惯打卡版本错误");
    validateDay(day, entry.value);
    validateMerge(entry.merge, entry.value, base => validateDay(day, base));
  }
  return data;
}

class HabitStore {
  constructor(vault, refresh, report, getWriter) {
    this.getWriter = getWriter;
    this.months = new Map();
    this.vault = vault;
    this.refresh = refresh;
    this.report = report;
    this.files = new Map();
    this.items = [];
    this.byId = new Map();
    this.pending = Promise.resolve();
    this.changed = new Set();
  }

  enqueue(operation) {
    const pending = this.pending.then(operation);
    this.pending = pending.catch(() => {});
    return pending;
  }

  open() {
    const root = this.vault.getAbstractFileByPath(folder);
    const paths = [];
    for (const entry of root?.children || []) {
      for (const file of entry.children || [entry]) {
        if (pattern.test(file.path) || deviceMonth.test(file.path)) paths.push(file.path);
      }
    }
    return this.load(paths);
  }

  watch(path) {
    if (!pattern.test(path) && !deviceMonth.test(path)) return;
    this.changed.add(path);
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      const paths = [...this.changed];
      this.changed.clear();
      this.load(paths).catch(this.report);
    }, 300);
  }

  load(paths) {
    return this.enqueue(async () => {
      const changed = new Set();
      for (let i = 0; i < paths.length; i += 12) {
        await Promise.all(paths.slice(i, i + 12).map(async path => {
          const file = this.vault.getAbstractFileByPath(path);
          try {
            if (deviceMonth.test(path)) {
              const month = file && parseDeviceMonth(path, await this.vault.read(file));
              this.updateMonth(path, month, changed);
              return;
            }
            if (!file) {
              if (this.files.delete(path)) changed.add(path);
              return;
            }
            const data = parse(path, await this.vault.read(file));
            if (same(this.files.get(path), data)) return;
            this.files.set(path, data);
            changed.add(path);
          } catch (e) {
            this.report(Error("无法读取 " + path + "，请检查同步或文件内容。" + e.message));
          }
        }));
      }
      if (changed.size) this.rebuild(changed);
    });
  }

  updateMonth(path, data, changed) {
    const month = deviceMonth.exec(path)[1];
    const sources = this.months.get(month) || new Map();
    const old = sources.get(path);
    // Monthly entries are append-only by day. A reset is an explicit newer entry.
    if (old && data) {
      for (const [key, prior] of Object.entries(old.entries)) {
        if (prior.merge && (data.entries[key]?.revision || 0) < prior.revision) data.entries[key] = prior;
      }
    }
    const next = new Map(sources);
    if (data) next.set(path, data);
    else next.delete(path);
    for (const key of new Set([...Object.keys(old?.entries || {}), ...Object.keys(data?.entries || {})])) {
      if (same(old?.entries[key], data?.entries[key])) continue;
      // Reject inconsistent copies of a tap before replacing the last readable month.
      if (next.size > 1 && data?.entries[key]?.merge) mergeDay(next, key);
      changed.add(folder + "/" + key + ".json");
    }
    if (next.size) this.months.set(month, next);
    else this.months.delete(month);
  }

  latest(id, day) {
    return mergeDay(this.months.get(day.slice(0, 7)), id + "/" + day);
  }

  dayRecord(id, day) {
    const base = folder + "/" + id + "/";
    return this.latest(id, day)?.value ?? this.files.get(base + day + ".json") ??
      this.files.get(base + day.slice(0, 7) + ".json")?.days[day];
  }

  rebuild(paths) {
    const touched = new Set();
    for (const path of paths) {
      const [, id, day] = pattern.exec(path);
      const days = !day ? [] : day.length === 10 ? [day] : Array.from({ length: 31 }, (_, i) =>
        day + "-" + String(i + 1).padStart(2, "0"));
      // A monthly copy and the subsequent removal of its daily source are invisible.
      const old = this.byId.get(id);
      if (day && days.every(date => sameDay(old?.records[date], this.dayRecord(id, date)))) continue;
      if (!touched.has(id)) {
        this.byId.set(id, { habit: old?.habit, records: { ...old?.records } });
        touched.add(id);
      }
      const item = this.byId.get(id);
      if (!day) item.habit = this.files.get(path);
      else {
        for (const date of days) {
          const value = this.dayRecord(id, date);
          if (value) item.records[date] = value;
          else delete item.records[date];
        }
      }
    }
    if (!touched.size) return;
    this.items = [...this.byId.values()].filter(item => item.habit && !item.habit.deleted)
      .sort((a, b) => a.habit.order - b.habit.order || a.habit.id.localeCompare(b.habit.id));
    this.refresh();
  }

  overview(day = today(), weekStart = "monday") {
    for (const item of this.items) {
      if (item.day !== day || item.weekStart !== weekStart) {
        item.stats = summary(item.habit, item.records, day, weekStart);
        item.day = day;
        item.weekStart = weekStart;
      }
    }
    return this.items;
  }

  save(habit, previous) {
    validate(habit);
    return this.write(folder + "/" + habit.id + ".json", previous, habit);
  }

  async record(habit, day, previous, next, action) {
    if (!validDate(day) || day > today() || day < habit.start || habit.archived) throw Error("该日期无法打卡");
    // The journal form submits an empty textarea even when only the mood changed.
    if (action === "journal" && previous?.note === undefined && next.note === "") {
      next = { ...next, note: undefined };
    }
    return this.write(folder + "/" + habit.id + "/" + day + ".json", previous, next, habit, action);
  }

  async writeMonth(habit, day, previous, value, action, writer, conflict) {
    const id = habit.id;
    const month = day.slice(0, 7);
    const path = monthlyFolder + "/" + month + "-" + writer + ".json";
    const dir = this.vault.getAbstractFileByPath(monthlyFolder);
    const sources = this.months.get(month) || new Map();
    const key = id + "/" + day;
    let latest = this.latest(id, day);
    const check = new Set(sources.keys());
    for (const file of dir?.children || []) {
      if (deviceMonth.exec(file.path)?.[1] === month) check.add(file.path);
    }
    // A sync may already have changed disk before its debounced notification.
    for (const other of check) {
      if (other === path) continue;
      const file = this.vault.getAbstractFileByPath(other);
      const data = file && parseDeviceMonth(other, await this.vault.read(file));
      if (same(data?.entries[key], sources.get(other)?.entries[key])) continue;
      if (!data || !action) conflict(other);
      const changed = new Set();
      this.updateMonth(other, data, changed);
      this.rebuild(changed);
      latest = this.latest(id, day);
    }
    if (!latest) {
      for (const date of [day, month]) {
        const legacy = folder + "/" + id + "/" + date + ".json";
        const file = this.vault.getAbstractFileByPath(legacy);
        const data = file ? parse(legacy, await this.vault.read(file)) : undefined;
        if (!same(data, this.files.get(legacy))) conflict(legacy);
      }
    }
    const old = sources.get(path);
    const current = this.dayRecord(id, day);
    if (!sameDay(current, previous)) {
      // Reapply the user's intent after a queued tap or a just-delivered sync.
      if (action === "journal") {
        const draft = { ...current };
        for (const field of ["note", "mood"]) {
          if (previous?.[field] === value[field]) continue;
          if (current?.[field] !== previous?.[field] && current?.[field] !== value[field]) conflict();
          draft[field] = value[field];
        }
        value = draft;
      } else if (action) {
        const amount = action === "set" ? value.amount : Number((value.amount - (previous?.amount || 0)).toFixed(6));
        value = progress(habit, current, action, amount);
      } else conflict();
      previous = current;
    }
    const entry = newEntry(latest, previous, value, habit, action, writer);
    const text = JSON.stringify({ version: 1, month, entries: { ...old?.entries, [key]: entry } });
    const data = parseDeviceMonth(path, text);
    const file = this.vault.getAbstractFileByPath(path);
    if (file) {
      await this.vault.process(file, current => {
        if (!same(parseDeviceMonth(path, current), old)) conflict(path);
        return text;
      });
    } else {
      if (old) conflict(path);
      if (!dir) await this.vault.createFolder(monthlyFolder);
      await this.vault.create(path, text);
    }
    const changed = new Set();
    this.updateMonth(path, data, changed);
    this.rebuild(changed);
    return entry.value;
  }

  write(path, previous, next, owner, action) {
    return this.enqueue(async () => {
      const conflict = (target = path) => {
        this.watch(target);
        throw Error("习惯已发生变化，请待同步刷新后重试。未覆盖原记录。");
      };
      if (owner && !same(this.files.get(folder + "/" + owner.id + ".json"), owner)) conflict();
      const [, id, day] = pattern.exec(path);
      if (day) {
        const current = this.dayRecord(id, day);
        if (!action && !sameDay(current, previous)) conflict();
        if (sameDay(previous, next) && action !== "set") return;
        const writer = this.getWriter?.();
        if (writer) return this.writeMonth(owner, day, previous, next, action, writer, conflict);
        if (!sameDay(current, previous)) conflict();
        if (this.latest(id, day)) throw Error("设备编号不可用，请检查本机存储后重试。");
      } else {
        if (!same(this.files.get(path), previous)) conflict();
        if (same(previous, next)) return;
      }
      const text = JSON.stringify(next, null, 2);
      const data = parse(path, text);
      const file = this.vault.getAbstractFileByPath(path);
      if (file) {
        await this.vault.process(file, current => {
          if (!same(parse(path, current), previous)) conflict();
          return text;
        });
      } else {
        if (previous || day) {
          if (!day || this.files.has(path)) conflict();
          const archive = folder + "/" + id + "/" + day.slice(0, 7) + ".json";
          const month = this.vault.getAbstractFileByPath(archive);
          const record = month && parse(archive, await this.vault.read(month)).days[day];
          if (!same(record ?? undefined, previous)) {
            this.watch(archive);
            conflict();
          }
        }
        const dir = path.slice(0, path.lastIndexOf("/"));
        if (!this.vault.getAbstractFileByPath(dir)) await this.vault.createFolder(dir);
        await this.vault.create(path, text);
      }
      this.files.set(path, data);
      this.rebuild([path]);
      return data;
    });
  }
}

module.exports = { HabitStore };
