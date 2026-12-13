const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("mobile quick add saves today for lists, tomorrow for the calendar, or the open agenda day", async () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const pluginModule = { exports: {} };
  runInNewContext(`${source}\nmodule.exports.View = DailyFlowView;`, {
    module: pluginModule, Date,
    require: name => name === "obsidian" ? {
      Platform: { isMobile: true }, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : require(name)
  });
  const plugin = { data: require("./core").createEmptyData(), async setDailyData(data) { this.data = data; } };
  const view = new pluginModule.exports.View({}, plugin);
  view.render = () => {};
  const now = new Date(2026, 11, 31, 23, 59);
  const add = async expected => {
    view.openMobileQuickAdd(now);
    assert.equal(view.activeTaskComposer.dueDate, expected);
    view.activeTaskComposer.title = "新增" + plugin.data.tasks.length;
    const title = view.activeTaskComposer.title;
    await view.saveTaskComposer(true);
    assert.equal(plugin.data.tasks.find(task => task.title === title).dueDate, expected);
  };
  await add("2026-12-31");
  view.section = "calendar";
  view.anchorDate = new Date(2027, 2, 1);
  await add("2027-01-01");
  view.openMobileAgenda("2026-12-28");
  await add("2026-12-28");
  view.openMobileAgenda("2027-01-02");
  await add("2027-01-02");
  view.openMobileAgenda(null);
  await add("2027-01-01");
  view.openMobileAgenda("2027-01-05");
  view.moveCalendar(1);
  await add("2027-01-01");
});

test("mobile trend controls have touch targets and clear the floating navigation", () => {
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-trend button\s*{[^}]*min-height: 44px/);
  assert.match(styles, /\.daily-flow-mobile \.daily-flow-trend-expanded\s*{[^}]*68px/);
  assert.match(styles, /\.is-history-open \.daily-flow-focus-overview:has\([^)]*\.daily-flow-trend\)\s*{[^}]*68px/);
});

test("mobile layout keeps responsive shell, focus, and calendar behavior", () => {
  assert.match(styles, /@media \(max-width:\s*900px\)/);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-shell\s*{/);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-focus-layout\s*{[^}]*grid-template-columns:\s*1fr/s);
  assert.match(styles, /@media \(max-width:\s*900px\)[\s\S]*\.daily-flow-month-grid,[\s\S]*\.daily-flow-week\s*{[^}]*min-width:\s*760px/s);
});

test("mobile Feishu settings wrap controls and keep the authorization link tappable", () => {
  assert.match(styles, /\.daily-flow-mobile-feishu \.setting-item-control\s*{[^}]*flex-wrap: wrap/);
  assert.match(styles, /\.daily-flow-mobile-feishu a\.mod-cta\s*{[^}]*min-height: 44px/);
});
