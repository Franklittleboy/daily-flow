const test = require("node:test");
const assert = require("node:assert/strict");
const core = require("./core");

test("task times survive normalization, edits and date changes; clearing or restoring manages event identity", () => {
  const schedule = { start: "10:00", end: "10:30", zone: "Asia/Shanghai" };
  let data = core.createTask(core.createEmptyData(), { title: "开会", dueDate: "2026-12-12", schedule });
  const { id, schedule: first } = data.tasks[0];
  assert.ok(first.key);
  data = core.updateTask(core.normalizeData(data), id, { dueDate: "2026-12-13" });
  assert.deepEqual(data.tasks[0].schedule, first);
  data = core.updateTask(data, id, { schedule: { ...first, start: "10:20", end: "" } });
  assert.equal(data.tasks[0].schedule.key, first.key);
  data = core.completeTask(core.completeTask(data, id), id, false);
  assert.notEqual(data.tasks[0].schedule.key, first.key);
  data = core.updateTask(data, id, { dueDate: null });
  assert.equal(data.tasks[0].schedule, undefined);
  data = core.updateTask(data, id, { dueDate: "2027-01-01" });
  assert.equal(data.tasks[0].schedule, undefined);
  data = core.updateTask(data, id, { schedule: { ...schedule, end: "09:00" } });
  assert.equal(data.tasks[0].schedule, undefined);
});
