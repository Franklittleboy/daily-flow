const test = require("node:test");
const assert = require("node:assert/strict");
const { parseTime, wheelValue } = require("./time-picker");

test("24-hour inputs normalize typed hours and reject invalid times", () => {
  for (const [text, expected] of [["0000", "00:00"], ["9:05", "09:05"], ["935", "09:35"],
    ["12:00", "12:00"], ["13：01", "13:01"], ["2359", "23:59"]]) {
    assert.equal(parseTime(text), expected);
  }
  for (const text of ["", "9:", "29", "24:00", "23:60", "09:00 PM", "12:345"]) {
    assert.equal(parseTime(text), null);
  }
});

test("time wheels cross noon directly and loop in either direction without changing the other column", () => {
  assert.deepEqual([11, 12, 13, 23, 24, 25, -1, 48].map(i => wheelValue(i, 24)), [11, 12, 13, 23, 0, 1, 23, 0]);
  assert.deepEqual([59, 60, -1, 120].map(i => wheelValue(i, 60)), [59, 0, 59, 0]);
});

test("Escape discards a wheel edit even if removing the focused column triggers focusout", t => {
  const { timeField } = require("./time-picker");
  const changes = [];
  const previous = global.document;
  t.after(() => { if (previous) global.document = previous; else delete global.document; });
  global.document = { createElement: tag => ({
    tagName: tag.toUpperCase(), children: [], style: {}, offsetHeight: 32,
    classList: { add() {}, remove() {} }, setAttribute() {}, focus() {}, blur() {},
    get firstChild() { return this.children[0]; },
    append(...nodes) { this.children.push(...nodes); },
    addEventListener(name, callback) { this["on" + name] = callback; },
    getBoundingClientRect() { return { top: 0, bottom: 32, left: 0 }; },
    ownerDocument: { defaultView: { innerWidth: 400, innerHeight: 600 } },
    contains() { return false; }
  }) };
  const field = timeField("开始时间", "23:59", { getIcon: () => ({}), onChange: value => changes.push(value) });
  const input = field.firstChild;
  input.select = () => {};
  input.onclick();
  const panel = field.children.at(-1);
  const hours = panel.firstChild.firstChild;
  panel.remove = () => field.onfocusout({ target: hours });
  const event = { target: hours, preventDefault() {}, stopPropagation() {} };
  hours.onkeydown({ ...event, key: "ArrowDown" });
  assert.equal(input.value, "00:59");
  field.onkeydown({ ...event, key: "Escape" });
  assert.equal(input.value, "23:59");
  assert.deepEqual(changes, []);
  input.value = "1330";
  field.onkeydown({ ...event, target: input, key: "Enter" });
  field.onfocusout({ target: input });
  assert.deepEqual(changes, ["13:30"]);
});
