const { validDate, validate, today, summary } = require("./habits");

const folder = "DailyFlow/Habits";
const pattern = /^DailyFlow\/Habits\/([a-zA-Z0-9-]+)(?:\/(\d{4}-\d{2}(?:-\d{2})?))?\.json$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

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

class HabitStore {
  constructor(vault, refresh, report) {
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
        if (pattern.test(file.path)) paths.push(file.path);
      }
    }
    return this.load(paths);
  }

  watch(path) {
    if (!pattern.test(path)) return;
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
          if (!file) {
            if (this.files.delete(path)) changed.add(path);
            return;
          }
          try {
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

  // An individual day overrides an immutable archive, including an explicit reset ({}).
  dayRecord(id, day) {
    const base = folder + "/" + id + "/";
    return this.files.get(base + day + ".json") ?? this.files.get(base + day.slice(0, 7) + ".json")?.days[day];
  }

  rebuild(paths) {
    const touched = new Set();
    for (const path of paths) {
      const [, id, day] = pattern.exec(path);
      if (!touched.has(id)) {
        const old = this.byId.get(id);
        this.byId.set(id, { habit: old?.habit, records: { ...old?.records } });
        touched.add(id);
      }
      const item = this.byId.get(id);
      if (!day) item.habit = this.files.get(path);
      else {
        const days = day.length === 10 ? [day] : Array.from({ length: 31 }, (_, i) =>
          day + "-" + String(i + 1).padStart(2, "0"));
        for (const date of days) {
          const value = this.dayRecord(id, date);
          if (value) item.records[date] = value;
          else delete item.records[date];
        }
      }
    }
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

  async record(habit, day, previous, next) {
    if (!validDate(day) || day > today() || day < habit.start || habit.archived) throw Error("该日期无法打卡");
    return this.write(folder + "/" + habit.id + "/" + day + ".json", previous, next, habit);
  }

  write(path, previous, next, owner) {
    return this.enqueue(async () => {
      const conflict = () => {
        this.watch(path);
        throw Error("习惯已发生变化，请待同步刷新后重试。未覆盖原记录。");
      };
      if (owner && !same(this.files.get(folder + "/" + owner.id + ".json"), owner)) conflict();
      const [, id, day] = pattern.exec(path);
      if (!same(day ? this.dayRecord(id, day) : this.files.get(path), previous)) conflict();
      if (same(previous, next)) return;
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
