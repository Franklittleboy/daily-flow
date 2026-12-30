const test = require("node:test");
const assert = require("node:assert/strict");
const { archiveDeletions } = require("./auto-archive");
const { parseMonth } = require("./monthly-records");

const day = 86400000;
const now = new Date(2026, 11, 28, 12).getTime();
const marker = id => "---\nid: " + id + "\ndailyFlowDeleted: true\n---\n";
const one = "DailyFlow/Tasks/one.md", two = "DailyFlow/Tasks/two.md";

function fixture() {
  const files = new Map(), records = new Map(), trash = [], writes = [], local = new Map();
  const add = (path, text, mtime, record) => {
    files.set(path, { path, text, stat: { mtime } });
    if (record) records.set(path, { text, ...record });
  };
  const vault = {
    getAbstractFileByPath: path => files.get(path),
    read: async file => file.text,
    createFolder: async path => files.set(path, { path }),
    create: async (path, text) => {
      assert.equal(files.has(path), false);
      writes.push(path);
      add(path, text, now);
      return files.get(path);
    },
    process: async (file, change) => { file.text = change(file.text); writes.push(file.path); },
    trash: async file => { trash.push(file.path); files.delete(file.path); }
  };
  const app = { vault, loadLocalStorage: k => local.get(k), saveLocalStorage: (k, v) => local.set(k, v) };
  const reload = () => {
    for (const [path, f] of files) if (path.endsWith(".json")) records.set(path, parseMonth(path, f.text));
  };
  add(one, marker("task-1"), now - 3 * day, { deleted: "task-1" });
  add(two, marker("task-2"), now - 2 * day, { deleted: "task-2" });
  return { vault, files, writes, trash, records, reload, add, run: (time = now, idle = () => true) =>
    archiveDeletions({ app, records }, idle, time) };
}

test("only unchanged deletion markers are retired after an independently verified monthly copy settles", async () => {
  const f = fixture();
  f.add("DailyFlow/Tasks/note.md", marker("task-extra") + "正文", now - 3 * day, { deleted: "task-extra" });
  f.add("DailyFlow/Tasks/new.md", marker("task-new"), now, { deleted: "task-new" });
  await f.run();
  assert.deepEqual(f.trash, []);
  assert.equal(f.writes.length, 1);
  assert.deepEqual(JSON.parse(f.files.get(f.writes[0]).text).deleted, ["task-1", "task-2"]);
  f.reload();
  await f.run(now + 1000);
  assert.deepEqual(f.trash, []);
  f.files.get(two).text += "外部补记";
  await f.run(now + day);
  assert.deepEqual(f.trash, [one]);
  assert.ok(f.files.get(two).text.endsWith("外部补记"));
});

test("failed, interrupted or stale archival leaves originals for automatic retry", async () => {
  const f = fixture();
  const create = f.vault.create;
  f.vault.create = async () => { throw Error("offline"); };
  await assert.rejects(f.run(), /offline/);
  f.vault.create = create;
  await f.run();
  f.reload();
  await f.run(now + 2 * day, () => false);
  assert.deepEqual(f.trash, []);
  const archive = f.files.get(f.writes[0]);
  const saved = archive.text;
  archive.text = "{}";
  await f.run(now + 2 * day);
  assert.deepEqual(f.trash, []);
  archive.text = saved;
  await f.run(now + 2 * day);
  assert.deepEqual(f.trash, [one, two]);
  assert.equal(f.writes.length, 1);
});

test("another device can finish cleanup, without rewriting the origin month or active tasks", async () => {
  const f = fixture();
  const remote = "DailyFlow/Archive/deleted-2026-12-phone.json";
  const text = JSON.stringify({ version: 1, month: "2026-12", deleted: ["task-1", "task-2"] });
  f.add(remote, text, now - 2 * day, parseMonth(remote, text));
  f.add("DailyFlow/Tasks/active.md", "---\nid: task-live\ntitle: 保留\n---\n", now - 3 * day, { task: { id: "task-live" } });
  await f.run();
  assert.deepEqual(f.trash, [one, two]);
  assert.deepEqual(f.writes, []);
  assert.equal(f.files.get(remote).text, text);
});

test("archiving more deletions preserves the earlier batch and rejects a racing change", async () => {
  const f = fixture();
  await f.run();
  f.reload();
  f.add("DailyFlow/Tasks/three.md", marker("task-3"), now - 3 * day, { deleted: "task-3" });
  const file = f.files.get(f.writes[0]);
  const first = file.text;
  file.text = first + " ";
  await assert.rejects(f.run(), /同步/);
  assert.deepEqual(f.trash, []);
  assert.equal(file.text, first + " ");
  file.text = first;
  await f.run();
  assert.deepEqual(JSON.parse(file.text).deleted, ["task-1", "task-2", "task-3"]);
});
