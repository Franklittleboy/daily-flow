const { test } = require("node:test");
const assert = require("node:assert/strict");
const core = require("./core");
const { readFileSync } = require("node:fs");
const mod = { exports: {} };
require("node:vm").runInNewContext(readFileSync(__dirname + "/obsidian-plugin.js", "utf8"), {
  module: mod, clearTimeout, setTimeout, require: name => name === "obsidian" ? {
    ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}, Notice: class {}
  } : require(name)
});

function fixture() {
  const p = new mod.exports();
  const writes = [], copies = [];
  let journal;
  p.app = { saveLocalStorage: (_, value) => { journal = structuredClone(value); } };
  p.noteDrafts = new Map();
  p.pendingSave = Promise.resolve();
  p.data = p.saved = core.normalizeData({ tasks: [{ title: "A", id: "a" }, { title: "B", id: "b" }] });
  p.store = {
    save: async (before, next) => writes.push([before.tasks[0].note, next.tasks[0].note, next.tasks[0].completed]),
    availablePath: async x => x, create: async (_, text) => copies.push(text)
  };
  p.refreshDataViews = () => {};
  const edit = note => p.persist(core.updateTask(p.data, "a", { note }), null, "a");
  return { p, edit, writes, copies, journal: () => journal };
}

test("typing keeps the draft immediately, batches writes and flushes before completing a task", async () => {
  const { p, edit, writes, journal } = fixture();
  const edits = Array.from({ length: 26 }, (_, i) => edit(String(i)));
  assert.equal(p.data.tasks[0].note, "25");
  assert.equal(journal()[0][1].note, "25");
  await p.persist(core.completeTask(p.data, "a"));
  await Promise.all(edits);
  assert.deepEqual(writes, [["", "25", false], ["25", "25", true]]);
  assert.equal(journal(), null);
});

test("idle saves, quota fallback and crash recovery preserve text without replacing a remote edit", async () => {
  const { p, edit, writes, journal } = fixture();
  const pending = edit("草稿");
  const drafts = journal();
  await pending;
  assert.equal(writes.length, 1);
  p.app.saveLocalStorage = () => { throw Error("quota"); };
  await edit("继续");
  assert.equal(writes.length, 2);
  for (const remote of ["", "其他设备"]) {
    const restart = fixture();
    restart.p.noteDrafts = new Map(drafts);
    restart.p.data.tasks[0].note = remote;
    await restart.p.recoverNotes();
    assert.equal(restart.p.data.tasks[0].note, remote || "草稿");
    assert.deepEqual(restart.copies, remote ? ["草稿"] : []);
  }
});

test("a failed write rolls back the view, keeps the local draft and allows later saves", async () => {
  const { p, journal, edit } = fixture();
  p.scheduleReload = () => {};
  const save = p.store.save;
  p.store.save = async () => { throw Error("offline"); };
  const pending = edit("离线修改");
  p.flushNote();
  await assert.rejects(pending, /offline/);
  assert.equal(p.data.tasks[0].note, "");
  assert.equal(journal()[0][1].note, "离线修改");
  p.store.save = save;
  await p.recoverNotes();
  assert.equal(p.data.tasks[0].note, "离线修改");
  assert.equal(journal(), null);
});

test("new edits arriving during a slow save keep a separate draft and preserve write order", async () => {
  const { p, edit, writes, journal } = fixture();
  let resume;
  const wait = new Promise(resolve => { resume = resolve; });
  const save = p.store.save;
  p.store.save = async (...args) => { await wait; await save(...args); };
  const first = edit("一");
  p.flushNote();
  const second = edit("二");
  resume();
  await first;
  assert.equal(journal()[0][1].note, "二");
  p.flushNote();
  await second;
  assert.deepEqual(writes, [["", "一", false], ["一", "二", false]]);
  assert.equal(journal(), null);
});
