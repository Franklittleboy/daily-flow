const { validDate, validate, today, summary } = require("./habits");

const folder = "DailyFlow/Habits";
const pattern = /^DailyFlow\/Habits\/([a-zA-Z0-9-]+)(?:\/(\d{4}-\d{2}-\d{2}))?\.json$/;
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function parse(path, text) {
  const [, id, day] = pattern.exec(path);
  const data = JSON.parse(text);
  if (day) {
    if (!validDate(day) || !data || typeof data !== "object" || Array.isArray(data) ||
        (data.status && !["done", "partial", "skip", "miss"].includes(data.status)) ||
        (data.amount !== undefined && (!Number.isFinite(data.amount) || data.amount < 0)) ||
        (data.mood !== undefined && typeof data.mood !== "string") ||
        (data.note !== undefined && typeof data.note !== "string")) throw Error("打卡记录格式错误");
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
      let changed = false;
      for (let i = 0; i < paths.length; i += 12) {
        await Promise.all(paths.slice(i, i + 12).map(async path => {
          const file = this.vault.getAbstractFileByPath(path);
          if (!file) {
            if (this.files.delete(path)) changed = true;
            return;
          }
          try {
            const data = parse(path, await this.vault.read(file));
            if (same(this.files.get(path), data)) return;
            this.files.set(path, data);
            changed = true;
          } catch (e) {
            this.report(Error("无法读取 " + path + "，请检查同步或文件内容。" + e.message));
          }
        }));
      }
      if (changed) this.rebuild();
    });
  }

  rebuild() {
    const byId = new Map();
    for (const [path, data] of this.files) {
      const [, id, day] = pattern.exec(path);
      if (!byId.has(id)) byId.set(id, { records: {} });
      const item = byId.get(id);
      if (day) item.records[day] = data;
      else item.habit = data;
    }
    this.items = [...byId.values()].filter(item => item.habit && !item.habit.deleted)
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
      if (!same(this.files.get(path), previous)) conflict();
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
        if (previous) conflict();
        const dir = path.slice(0, path.lastIndexOf("/"));
        if (!this.vault.getAbstractFileByPath(dir)) await this.vault.createFolder(dir);
        await this.vault.create(path, text);
      }
      this.files.set(path, data);
      this.rebuild();
      return data;
    });
  }
}

module.exports = { HabitStore };
