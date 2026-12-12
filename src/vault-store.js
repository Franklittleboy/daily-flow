const core = require("./core");

const ROOT = "DailyFlow";
const MARKER = ROOT + "/storage.json";
const ACTIVE = "daily-flow-active-focus";
const TASKS = ROOT + "/Tasks/";
const FOCUS = ROOT + "/Focus/";
const ATTACHMENTS = ROOT + "/Attachments/";

function fileId(id) {
  if (typeof id !== "string" || !id) throw Error("记录缺少 ID");
  if (/^[a-z0-9_-]+$/i.test(id) && !id.startsWith("encoded-")) return id;
  return "encoded-" + Array.from(new TextEncoder().encode(id), b => b.toString(16).padStart(2, "0")).join("");
}

function taskPath(id) {
  return TASKS + fileId(id) + ".md";
}

function sessionPath(session) {
  const date = session.startedAt.slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(date)) throw Error("专注记录日期无效");
  return FOCUS + date.replace("-", "/") + "/" + fileId(session.id) + ".json";
}

function isRecord(path) {
  return (path.startsWith(TASKS) && path.endsWith(".md")) ||
    (path.startsWith(FOCUS) && path.endsWith(".json"));
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function splitConfig(settings) {
  return { storageVersion: 1, settings };
}

class VaultStore {
  constructor(plugin, yaml) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.vault = plugin.app.vault;
    this.yaml = yaml;
    this.records = new Map();
  }

  hasTaskRecord(id) {
    return !!id && this.records.has(taskPath(id));
  }

  async ensureFolder(path) {
    if (!this.vault.getAbstractFileByPath(path)) await this.vault.createFolder(path);
  }

  async create(path, text) {
    await this.ensureFolder(path.slice(0, path.lastIndexOf("/")));
    const file = await this.vault.create(path, text);
    if (await this.vault.read(file) !== text) throw Error("写入校验失败 " + path);
  }

  async saveAttachment(id, name, bytes) {
    const extension = name.match(/\.[a-z0-9]{1,10}$/i)?.[0].toLowerCase() || ".bin";
    const path = ATTACHMENTS + fileId(id) + extension;
    await this.ensureFolder(ATTACHMENTS.slice(0, -1));
    const file = this.vault.getAbstractFileByPath(path) || await this.vault.createBinary(path, bytes);
    const saved = new Uint8Array(await this.vault.readBinary(file));
    if (saved.length !== bytes.byteLength || !new Uint8Array(bytes).every((byte, i) => byte === saved[i])) {
      throw Error("附件校验失败 " + path);
    }
    return path;
  }

  serializeTask(task, order, extra = {}) {
    const { note, ...fields } = task;
    const metadata = { ...extra, ...fields, dailyFlowOrder: order };
    return "---\n" + this.yaml.stringifyYaml(metadata).trimEnd() + "\n---\n" + note;
  }

  parse(path, text) {
    if (path.startsWith(FOCUS)) {
      const session = JSON.parse(text);
      if (sessionPath(session) !== path || !session.endedAt) throw Error("专注文件格式或名称不匹配 " + path);
      return { text, session };
    }
    const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
    const fields = match && this.yaml.parseYaml(match[1]);
    if (!fields || taskPath(fields.id) !== path) throw Error("待办文件格式或名称不匹配 " + path);
    if (fields.dailyFlowDeleted === true) return { text, deleted: fields.id };
    const { dailyFlowOrder: order, ...task } = fields;
    if (typeof task.title !== "string") throw Error("待办缺少标题 " + path);
    task.note = text.slice(match[0].length);
    const extra = { ...fields };
    for (const key of Object.keys(core.normalizeData({ tasks: [task] }).tasks[0])) delete extra[key];
    delete extra.dailyFlowOrder;
    return { text, task, order, extra };
  }

  // The vault index can still be empty during plugin startup.
  async recordPaths() {
    const adapter = this.vault.adapter;
    const paths = [];
    const pending = [TASKS.slice(0, -1), FOCUS.slice(0, -1)];
    while (pending.length) {
      const folder = pending.pop();
      if (!await adapter.exists(folder)) continue;
      const listing = await adapter.list(folder);
      paths.push(...listing.files.filter(isRecord));
      pending.push(...listing.folders.filter(path => /^DailyFlow\/Focus\/\d{4}(\/\d{2}-\d{2})?$/.test(path)));
    }
    return paths;
  }

  async open(config) {
    const adapter = this.vault.adapter;
    if (config?.storageVersion && config.storageVersion !== 1) throw Error("请升级 DailyFlow。");
    if (!await adapter.exists(MARKER)) {
      if (config?.storageVersion || config?.tasks?.length || config?.focusSessions?.length || await adapter.exists(ROOT)) {
        throw Error("请检查仓库中的 DailyFlow 文件夹并等待数据同步完成。");
      }
      await adapter.mkdir(ROOT);
      await adapter.write(MARKER, JSON.stringify({ version: 1 }));
    }
    return this.read(config);
  }

  async read(config, changed) {
    const adapter = this.vault.adapter;
    if (!await adapter.exists(MARKER) || JSON.parse(await adapter.read(MARKER)).version !== 1) {
      throw Error("请等待 DailyFlow 文件夹同步完成后重新加载插件。");
    }
    const records = new Map();
    const tasks = [];
    const focusSessions = [];
    const paths = changed ? [...changed].filter(isRecord) : await this.recordPaths();
    if (changed) {
      for (const [path, record] of this.records) {
        if (!changed.has(path)) records.set(path, record);
      }
    }
    for (let start = 0; start < paths.length; start += 16) {
      const batch = paths.slice(start, start + 16);
      await Promise.all(batch.map(async path => {
        if (changed && !await adapter.exists(path)) return;
        records.set(path, this.parse(path, await adapter.read(path)));
      }));
    }
    for (const record of records.values()) {
      if (record.deleted) continue;
      if (record.task) tasks.push(record);
      else focusSessions.push(record.session);
    }
    tasks.sort((a, b) => a.order - b.order || a.task.id.localeCompare(b.task.id));
    focusSessions.sort((a, b) => Date.parse(a.endedAt) - Date.parse(b.endedAt) || a.id.localeCompare(b.id));
    let activeFocus = this.app.loadLocalStorage(ACTIVE);
    if (activeFocus && focusSessions.some(s => s.id === activeFocus.sessionId)) activeFocus = null;
    const data = core.normalizeData({ ...config, activeFocus, tasks: tasks.map(r => r.task), focusSessions });
    if (data.focusSessions.length !== focusSessions.length) throw Error("专注记录格式错误，请检查 DailyFlow/Focus。");
    this.records = records;
    return data;
  }

  async writeRecord(path, text) {
    const previous = this.records.get(path);
    const file = this.vault.getAbstractFileByPath(path);
    const record = this.parse(path, text);
    const conflict = Error("文件已被其他设备修改 " + path);
    try {
      if (previous) {
        if (!file) throw conflict;
        await this.vault.process(file, current => {
          if (current !== previous.text && current !== text) throw conflict;
          return text;
        });
      } else if (file) {
        if (await this.vault.read(file) !== text) throw conflict;
      } else {
        await this.create(path, text);
      }
    } catch (error) {
      if (error !== conflict) throw error;
      const copy = ROOT + "/Conflicts/" + Date.now() + "-" + path.split("/").pop();
      await this.create(copy, text);
      throw Error("检测到同时编辑，已保留本次修改至 " + copy);
    }
    this.records.set(path, record);
  }

  async save(previous, next) {
    for (const [key, pathFor] of [["focusSessions", sessionPath], ["tasks", task => taskPath(task.id)]]) {
      const old = new Map(previous[key].map(item => [item.id, item]));
      for (const [index, item] of next[key].entries()) {
        const original = old.get(item.id);
        old.delete(item.id);
        if (same(original, item)) continue;
        const path = pathFor(item);
        if (key === "focusSessions") {
          await this.writeRecord(path, JSON.stringify(item, null, 2));
        } else {
          const record = this.records.get(path);
          const before = next.tasks[index - 1];
          const after = next.tasks[index + 1];
          const left = before && this.records.get(taskPath(before.id))?.order;
          const right = after && this.records.get(taskPath(after.id))?.order;
          const order = record?.order ?? (right == null ? (left ?? -1) + 1 : ((left ?? right - 2) + right) / 2);
          await this.writeRecord(path, this.serializeTask(item, order, record?.extra));
        }
      }
      if (key === "tasks") {
        for (const id of old.keys()) {
          const deleted = this.yaml.stringifyYaml({ id, dailyFlowDeleted: true });
          await this.writeRecord(taskPath(id), "---\n" + deleted.trimEnd() + "\n---\n");
        }
      }
    }
    if (!same(previous.settings, next.settings)) await this.plugin.saveData(splitConfig(next.settings));
    if (!same(previous.activeFocus, next.activeFocus)) this.app.saveLocalStorage(ACTIVE, next.activeFocus);
  }
}

module.exports = { VaultStore, MARKER, ATTACHMENTS, isRecord };
