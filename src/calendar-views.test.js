const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("calendar views keep accepted month and week behavior", () => {
  assert.match(source, /core\.formatLunarDay\(cell\.date\)/);
  assert.match(source, /getVisibleMonthTaskCount\(/);
  assert.match(source, /daily-flow-day-overflow-row/);
  assert.match(source, /daily-flow-more-button/);
  assert.match(source, /openMonthDayList\(cell\.date\)/);
  assert.match(source, /renderMonthDayList\(main\)/);
  assert.match(source, /positionMonthDayListCard\(/);
  assert.match(source, /resetCalendarViewport\(/);
  assert.match(source, /getSlidingMonthCells\(/);
  assert.match(source, /clearCalendarSnapTimer\("week"\)/);
  assert.match(source, /clearCalendarSnapTimer\("month"\)/);
  assert.match(source, /getSlidingWeekPanels\(/);
  assert.match(source, /getWeekDays\(anchorDate,\s*this\.plugin\.data\.settings\.weekStartsOn\)/);
  assert.match(source, /tasksForDate\(date\)[\s\S]*Number\(a\.completed\) - Number\(b\.completed\)/s);
  assert.match(source, /weekdayLabels\(\)/);
  assert.match(source, /daily-flow-week-all-day/);
  assert.match(source, /daily-flow-week-resizer/);
  assert.match(source, /for \(let hour = 0; hour < 24; hour \+= 1\)/);
  assert.match(source, /timeScroll\.scrollTop = 8 \* 64/);
  assert.match(styles, /\.daily-flow-calendar-task\.is-todo/);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-more-button/);
  assert.match(styles, /\.daily-flow-month-day-list-card/);
  assert.match(styles, /\.daily-flow-week-viewport/);
  assert.match(styles, /\.daily-flow-month-viewport/);
  assert.match(styles, /\.daily-flow-day-overflow-row/);
  assert.doesNotMatch(source, /daily-flow-week-index/);
});
