const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdir, mkdtemp, rm, utimes, writeFile, readFile, readdir } = require("node:fs/promises");
const { join, dirname } = require("node:path");
const { tmpdir } = require("node:os");

test("offline archive exports only to a fresh sibling, verifies originals and preserves recent updates", async t => {
  const { compactHistory } = await import("../scripts/compact-history.mjs");
  const dir = await mkdtemp(join(tmpdir(), "dailyflow-packed-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const src = join(dir, "source"), dest = join(dir, "new");
  const records = new Map();
  const add = async (path, text) => {
    const target = join(src, path);
    await mkdir(dirname(target), { recursive: true });
    records.set(path, text);
    await writeFile(target, text);
    const date = new Date(2025, 2, 3);
    await utimes(target, date, date);
  };
  await add("storage.json", '{"version":1}');
  await add("Attachments/photo.bin", Buffer.from([0, 254, 3]));
  await add("Tasks/kept.md", "---\nid: task-note\ndailyFlowDeleted: true\n---\n正文");
  for (const day of ["01", "02", "03"]) {
    const startedAt = "2025-03-" + day + "T12:00:00Z";
    await add("Focus/2025/03-" + day + "/time.json", JSON.stringify({ id: day, startedAt, endedAt: startedAt }));
    await add("Tasks/" + day + ".md", "---\nid: task-" + day + "\ndailyFlowDeleted: true\n---\n");
    await add("Habits/h/2025-03-" + day + ".json", JSON.stringify({ note: day, status: "done", amount: 2 }));
  }
  await add("Habits/h/2025-12-25.json", "{}");
  await add("Habits/h/2026-01-04.json", "{}");
  const now = new Date(2026, 0, 6);
  const plan = await compactHistory(src, null, now);
  assert.deepEqual(plan, { before: "2025-12", files: 14, grouped: 9, archives: 3, result: 8 });
  assert.deepEqual(await readdir(dir), ["source"]);
  await assert.rejects(compactHistory(src, join(src, "unsafe"), now), /不得/);
  assert.deepEqual(await compactHistory(src, dest, now), plan);
  await assert.rejects(compactHistory(src, dest, now), /EEXIST/);
  for (const [path, bytes] of records) assert.deepEqual(await readFile(join(src, path)), Buffer.from(bytes));
  for (const path of ["Attachments/photo.bin", "Tasks/kept.md", "Habits/h/2025-12-25.json", "Habits/h/2026-01-04.json"]) {
    assert.deepEqual(await readFile(join(dest, path)), Buffer.from(records.get(path)));
  }
  const read = async name => JSON.parse(await readFile(join(dest, name), "utf8"));
  assert.equal((await read("Archive/focus-2025-03-history.json")).focus.length, 3);
  assert.deepEqual((await read("Archive/deleted-2025-03.json")).deleted, ["task-01", "task-02", "task-03"]);
  assert.equal((await read("Habits/h/2025-03.json")).days["2025-03-02"].note, "02");
  assert.equal((await compactHistory(dest, null, now)).grouped, 0);
  await add("Habits/h/2025-03-02.json", "{");
  await assert.rejects(compactHistory(src, null, now), SyntaxError);
});
