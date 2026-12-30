const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, rm, readFile, writeFile, mkdir, readdir, access } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const core = require("./core");
const { VaultStore, MARKER } = require("./vault-store");

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "daily-flow-store-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const files = new Map();
  const local = new Map();
  const dir = ".obsidian/plugins/daily-flow";
  const adapter = {
    mkdir: path => mkdir(join(root, path)),
    read: path => readFile(join(root, path), "utf8"),
    write: (path, data) => writeFile(join(root, path), data),
    exists: path => access(join(root, path)).then(() => true, () => false),
    async list(path) {
      const result = { folders: [], files: [] };
      for (const entry of await readdir(join(root, path), { withFileTypes: true })) {
        result[entry.isDirectory() ? "folders" : "files"].push(path + "/" + entry.name);
      }
      return result;
    }
  };
  const vault = {
    adapter,
    getAbstractFileByPath: path => files.get(path),
    async createFolder(path) {
      await mkdir(join(root, path), { recursive: true });
      files.set(path, { path });
    },
    async create(path, text) {
      await writeFile(join(root, path), text, { flag: "wx" });
      files.set(path, { path });
      return files.get(path);
    },
    read: file => adapter.read(file.path),
    createBinary: (path, bytes) => vault.create(path, new Uint8Array(bytes)),
    readBinary: file => readFile(join(root, file.path)),
    async process(file, transform) {
      await adapter.write(file.path, transform(await vault.read(file)));
    }
  };
  await vault.createFolder(dir);
  const plugin = {
    manifest: { dir },
    app: { vault, loadLocalStorage: key => local.get(key), saveLocalStorage: (k, v) => local.set(k, v) },
    loadData: async () => JSON.parse(await adapter.read(dir + "/data.json")),
    saveData: data => adapter.write(dir + "/data.json", JSON.stringify(data))
  };
  const newStore = () => new VaultStore(plugin, { parseYaml: JSON.parse, stringifyYaml: JSON.stringify });
  const raw = core.normalizeData({
    tasks: [
      { id: "first", title: "图片", note: "# 一\n---\n二", attachments: [
        { id: "image", name: "photo.png", path: "" }
      ] },
      { id: "second", title: "任务二", subtasks: [{ title: "子任务" }] }
    ],
    focusSessions: [{ id: "focus1", startedAt: "2026-12-12T01:00:00Z", endedAt: "2026-12-12T01:25:00Z", completed: true }]
  });
  await plugin.saveData({ storageVersion: 1, settings: raw.settings });
  return { raw, vault, plugin, adapter, newStore, store: newStore() };
}

test("new vault saves each task, attachment and focus session independently and cold loads without the index", async t => {
  const { raw, vault, plugin, adapter, store, newStore } = await fixture(t);
  const empty = await store.open(null);
  const path = await store.saveAttachment("photo.png", Uint8Array.from([1, 2, 3]).buffer);
  assert.match(path, /^DailyFlow\/Attachments\/\d{4}-\d\d-\d\d photo\.png$/);
  raw.tasks[0].attachments[0].path = path;
  const second = await store.saveAttachment("photo.png", Uint8Array.from([4]).buffer);
  assert.equal(second, path.replace(".png", " (2).png"));
  assert.equal(await adapter.read(path), "\x01\x02\x03");
  await store.save(empty, raw);
  assert.deepEqual(await plugin.loadData(), { storageVersion: 1, settings: raw.settings });
  vault.getAbstractFileByPath = () => null;
  assert.deepEqual(await newStore().open(await plugin.loadData()), raw);
  const date = core.formatLocalDate(new Date(raw.tasks[0].createdAt));
  assert.doesNotMatch(await adapter.read("DailyFlow/Tasks/" + date + " 图片.md"), /base64/);
  assert.match(store.paths.focusSessions.get("focus1"), / \d\d-\d\d-\d\d 自由专注\.json$/);
});

test("local names handle forbidden characters, collisions and stable edits", async t => {
  const { raw, store, adapter, plugin } = await fixture(t);
  const start = new Date(2026, 0, 1, 0, 3, 7).toISOString();
  for (const task of raw.tasks) Object.assign(task, { title: "项目 / A:*?|#[]<>...", createdAt: start });
  Object.assign(raw.focusSessions[0], { startedAt: start, taskId: "first" });
  raw.focusSessions.push({ ...raw.focusSessions[0], id: "focus2" });
  await store.save(await store.open(null), raw);
  const base = "DailyFlow/Tasks/2026-01-01 项目 A";
  assert.equal(store.paths.tasks.get("first"), base + ".md");
  assert.equal(store.paths.tasks.get("second"), base + " (2).md");
  assert.equal(store.paths.focusSessions.get("focus2"), "DailyFlow/Focus/2026/01-01/2026-01-01 00-03-07 项目 A (2).json");
  const edited = core.updateTask(raw, "first", { title: "新标题" });
  await store.save(raw, edited);
  assert.equal((await adapter.list("DailyFlow/Tasks")).files.length, 2);
  assert.deepEqual(await store.read(await plugin.loadData()), edited);
});

test("legacy and manually named records stay editable, duplicate IDs block reload", async t => {
  const { raw, vault, adapter, store, plugin } = await fixture(t);
  await store.open(null);
  await vault.createFolder("DailyFlow/Tasks");
  const path = "DailyFlow/Tasks/first.md";
  const text = store.serializeTask(raw.tasks[0], 0);
  await vault.create(path, text);
  const config = await plugin.loadData();
  const original = await store.read(config);
  const edited = core.updateTask(original, "first", { note: "保留" });
  await store.save(original, edited);
  assert.ok((await adapter.read(path)).endsWith("保留"));
  const copy = "DailyFlow/Tasks/自定名字.md";
  await vault.create(copy, text);
  await assert.rejects(store.read(config, new Set([copy])), /ID 重复/);
  assert.equal(store.paths.tasks.get("first"), path);
});

test("independent edits survive sync and simultaneous changes keep a recoverable copy", async t => {
  const { raw, store, adapter, newStore, plugin } = await fixture(t);
  const a = raw;
  await store.save(await store.open(null), a);
  const other = newStore();
  const b = await other.read(await plugin.loadData());
  await store.save(a, core.updateTask(a, "first", { note: "A" }));
  await other.save(b, core.updateTask(b, "second", { note: "B" }));
  await assert.rejects(other.save(b, core.updateTask(b, "first", { note: "C" })), /Conflicts/);
  const [copy] = (await adapter.list("DailyFlow/Conflicts")).files;
  assert.ok((await adapter.read(copy)).endsWith("C"));
  const both = await store.read(await plugin.loadData());
  assert.deepEqual(both.tasks.map(task => task.note), ["A", "B"]);
  const inserted = core.createTask(both, { title: "中间", afterTaskId: "first" });
  await store.save(both, inserted);
  assert.deepEqual((await store.read(await plugin.loadData())).tasks, inserted.tasks);
  const removed = core.deleteTask(inserted, "first");
  await store.save(inserted, removed);
  assert.deepEqual((await store.read(await plugin.loadData())).tasks, removed.tasks);
  assert.equal(store.hasTaskRecord("first"), true);
  assert.equal(store.hasTaskRecord("missing"), false);
});

test("missing synced data and unrelated folders cannot initialize an empty store", async t => {
  const { store, plugin, vault, adapter } = await fixture(t);
  await assert.rejects(store.open(await plugin.loadData()), /同步完成/);
  await vault.createFolder("DailyFlow");
  await assert.rejects(store.open(null), /检查仓库/);
  assert.equal(await adapter.exists(MARKER), false);
});

test("repeated editor values do not touch the file timestamp or add sync work", async t => {
  const { raw, plugin, adapter, store } = await fixture(t);
  raw.tasks[0].updatedAt = "2026-01-01T00:00:00.000Z";
  await store.save(await store.open(null), raw);
  const writes = [];
  const write = adapter.write;
  adapter.write = (path, text) => { writes.push(path); return write(path, text); };
  const original = await store.read(await plugin.loadData());
  const first = original.tasks[0];
  const duplicate = core.updateTask(original, first.id, { note: first.note, subtasks: first.subtasks });
  await store.save(original, duplicate);
  assert.deepEqual(writes, []);
  const changed = core.updateTask(duplicate, first.id, { note: "新的内容" });
  await store.save(duplicate, changed);
  assert.deepEqual(writes, [store.paths.tasks.get(first.id)]);
});

test("manual list order survives a vault reload and a dated drop retains the event key", async t => {
  const { raw, store, newStore, plugin } = await fixture(t);
  const data = core.updateTask(raw, "first", { dueDate: "2027-06-10",
    schedule: { start: "12:30", end: "13:00", key: "event" } });
  await store.save(await store.open(null), data);
  const changed = core.updateTask(data, "second", { dueDate: "2027-06-12" });
  const moved = core.moveTask(changed, "first", ["second"], 1, "2027-06-12");
  await store.save(data, moved);
  const restored = await newStore().open(await plugin.loadData());
  const items = core.sortTasks(restored.tasks);
  assert.deepEqual(items.map(t => t.id), ["second", "first"]);
  assert.equal(items[1].dueDate, "2027-06-12");
  assert.deepEqual(items[1].schedule, data.tasks[0].schedule);
  const reordered = core.moveTask(restored, "first", ["second", "first"], 0);
  assert.deepEqual(core.sortTasks(reordered.tasks).map(t => t.id), ["first", "second"]);
});

test("opening and reloading synced records are read-only and a note edit writes one file", async t => {
  const { raw, store, plugin, adapter, newStore } = await fixture(t);
  await store.save(await store.open(null), raw);
  const writes = [];
  const write = adapter.write;
  adapter.write = (path, text) => { writes.push(path); return write(path, text); };
  const cold = newStore();
  const data = await cold.open(await plugin.loadData());
  const path = cold.paths.tasks.get("first");
  const refreshed = await cold.read(data, new Set([path]));
  await cold.save(data, refreshed);
  assert.deepEqual(writes, []);
  await cold.save(refreshed, core.updateTask(refreshed, "first", { note: "仅修改这一条" }));
  assert.deepEqual(writes, [path]);
});

test("echo notifications reuse the current snapshot but same-size remote edits are never ignored", async t => {
  const { raw, store, adapter } = await fixture(t);
  await store.save(await store.open(null), raw);
  const path = store.paths.tasks.get("first");
  assert.equal(await store.read(raw, new Set([path])), raw);
  await adapter.write(path, (await adapter.read(path)).replace("图片", "阅读"));
  const next = await store.read(raw, new Set([path]));
  assert.equal(next.tasks[0].title, "阅读");
  assert.equal(next.tasks[1], raw.tasks[1]);
  assert.equal(next.focusSessions, raw.focusSessions);
  assert.equal(raw.tasks[0].title, "图片");
});

test("opt-in focus writer partitions by device and month and blocks stale offline writes", async t => {
  const { plugin, raw, store, newStore, adapter } = await fixture(t);
  const app = plugin.app;
  app.saveLocalStorage("daily-flow-monthly-focus", true);
  const empty = await store.open(null);
  await store.save(empty, raw);
  const path = store.paths.focusSessions.get("focus1");
  assert.match(path, /^DailyFlow\/Archive\/focus-2026-12-[a-f0-9-]+\.json$/);
  const config = await plugin.loadData();
  const b = newStore(), stale = newStore();
  const snapshot = await stale.open(config);
  const current = await b.open(config);
  const append = (data, id, when = "2026-12-21T00:00:00Z") => ({ ...data,
    focusSessions: [...data.focusSessions, { ...raw.focusSessions[0], id, startedAt: when }] });
  const two = append(raw, "second");
  await store.save(raw, two);
  await assert.rejects(stale.save(snapshot, append(snapshot, "conflict")), /Conflicts/);
  assert.equal(JSON.parse(await adapter.read(path)).focus.length, 2);
  app.saveLocalStorage("daily-flow-focus-writer", null);
  const after = append(current, "phone");
  await b.save(current, after);
  assert.notEqual(b.paths.focusSessions.get("phone"), path);
  await b.save(after, append(after, "next", "2027-01-12T12:00:00Z"));
  assert.match(b.paths.focusSessions.get("next"), /2027-01/);
  const merged = await newStore().open(config);
  assert.deepEqual(merged.focusSessions.map(s => s.id).sort(), ["focus1", "next", "phone", "second"]);
});

test("old and monthly focus records deduplicate in either delivery order and never overwrite conflicts", async t => {
  const { raw, store, vault, adapter, newStore, plugin } = await fixture(t);
  raw.focusSessions[0].taskId = "first";
  await store.save(await store.open(null), raw);
  const path = "DailyFlow/Archive/focus-2026-12-history.json";
  const packed = { version: 1, month: "2026-12", focus: raw.focusSessions };
  await vault.createFolder("DailyFlow/Archive");
  await vault.create(path, JSON.stringify(packed));
  const config = await plugin.loadData();
  assert.equal((await newStore().open(config)).focusSessions.length, 1);
  await adapter.write(path, JSON.stringify({ ...packed, focus: [{ ...raw.focusSessions[0], completed: false }] }));
  await assert.rejects(newStore().open(config), /冲突/);
  await adapter.write(path, JSON.stringify(packed));
  const original = store.paths.focusSessions.get("focus1");
  const list = adapter.list;
  adapter.list = async dir => {
    const x = await list(dir);
    return { ...x, files: x.files.filter(file => file !== original) };
  };
  const archived = newStore();
  const loaded = await archived.open(config);
  await archived.save(loaded, core.deleteTask(loaded, "first"));
  assert.equal((await newStore().open(config)).focusSessions[0].taskId, null);
  assert.equal(await adapter.read(path), JSON.stringify(packed));
  await adapter.write(path, "{}");
  await assert.rejects(newStore().open(config), /格式错误/);
});

test("monthly deletion markers identify real deletions but never infer missing files are deleted", async t => {
  const { raw, store, vault, adapter, newStore, plugin } = await fixture(t);
  await store.save(await store.open(null), raw);
  const path = "DailyFlow/Archive/deleted-2026-11.json";
  const packed = { version: 1, month: "2026-11", deleted: ["retired"] };
  await vault.createFolder("DailyFlow/Archive");
  await vault.create(path, JSON.stringify(packed));
  const config = await plugin.loadData();
  const current = newStore();
  assert.equal((await current.open(config)).tasks.length, 2);
  assert.equal(current.hasTaskRecord("retired"), true);
  assert.equal(current.hasTaskRecord("in-transit"), false);
  await adapter.write(path, JSON.stringify({ ...packed, deleted: ["first"] }));
  await assert.rejects(current.read(config, new Set([path])), /冲突/);
  assert.equal(current.hasTaskRecord("retired"), true);
});

test("blocked or unavailable local caches fall back to the vault without creating sync files", async t => {
  const { openHeaders } = require("./task-header-cache");
  const prior = global.indexedDB;
  t.after(() => { if (prior) global.indexedDB = prior; else delete global.indexedDB; });
  global.indexedDB = { open() { throw Error("denied"); } };
  assert.equal(await openHeaders({ appId: "test" }), null);
  global.indexedDB = { open: () => ({}) };
  const { plugin, raw, store, newStore, adapter } = await fixture(t);
  plugin.app.appId = "temporary";
  await store.save(await store.open(null), raw);
  assert.deepEqual(await newStore().open(await plugin.loadData()), raw);
  assert.deepEqual((await adapter.list("DailyFlow")).files, [MARKER]);
});

test("automatic focus storage appends per device, survives restarts and never overwrites a different device", async t => {
  const { plugin, raw, store, newStore, adapter } = await fixture(t);
  plugin.monthlyFocus = true;
  await store.save(await store.open(null), raw);
  const first = store.paths.focusSessions.get("focus1");
  assert.match(first, /^DailyFlow\/Archive\/focus-2026-12-[a-f0-9-]+\.json$/);
  const append = (data, id) => ({ ...data, focusSessions: [...data.focusSessions, { ...data.focusSessions[0], id }] });
  const second = newStore();
  const data = await second.open(await plugin.loadData());
  await second.save(data, append(data, "second"));
  assert.equal(second.paths.focusSessions.get("second"), first);
  const saved = await adapter.read(first);
  const local = new Map();
  const phone = new VaultStore({ ...plugin, app: { ...plugin.app, loadLocalStorage: k => local.get(k),
    saveLocalStorage: (k, v) => local.set(k, v) } }, { parseYaml: JSON.parse });
  const offline = await phone.open(await plugin.loadData());
  await phone.save(offline, append(offline, "phone"));
  assert.notEqual(phone.paths.focusSessions.get("phone"), first);
  assert.equal(await adapter.read(first), saved);
  assert.equal((await newStore().open(await plugin.loadData())).focusSessions.length, 3);
});

test("missing device storage falls back to an independent focus record", async t => {
  const { plugin, store, raw, newStore } = await fixture(t);
  plugin.monthlyFocus = true;
  plugin.app.saveLocalStorage = () => {};
  await store.save(await store.open(null), raw);
  assert.ok(store.paths.focusSessions.get("focus1").startsWith("DailyFlow/Focus/"));
  assert.deepEqual((await newStore().open(await plugin.loadData())).focusSessions, raw.focusSessions);
});
