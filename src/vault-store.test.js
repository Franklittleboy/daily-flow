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
        { id: "image", name: "photo.png", path: "DailyFlow/Attachments/image.png" }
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
  const path = await store.saveAttachment("image", "photo.png", Uint8Array.from([1, 2, 3]).buffer);
  assert.equal(path, raw.tasks[0].attachments[0].path);
  await store.save(empty, raw);
  assert.deepEqual(await plugin.loadData(), { storageVersion: 1, settings: raw.settings });
  vault.getAbstractFileByPath = () => null;
  assert.deepEqual(await newStore().open(await plugin.loadData()), raw);
  assert.equal(await adapter.exists("DailyFlow/Attachments/image.png"), true);
  assert.doesNotMatch(await adapter.read("DailyFlow/Tasks/first.md"), /base64/);
  assert.equal(await adapter.exists("DailyFlow/Focus/2026/12-12/focus1.json"), true);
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
