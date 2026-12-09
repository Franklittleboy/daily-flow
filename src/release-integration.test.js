const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const test = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

test("release integration keeps all accepted feature areas", () => {
  assert.match(source, /daily-flow-focus-task-binding/);
  assert.match(source, /core\.formatLunarDay\(cell\.date\)/);
  assert.match(source, /daily-flow-week-all-day/);
  assert.match(source, /daily-flow-detail-md-body/);
  assert.match(styles, /@media \(max-width:\s*900px\)/);
});

test("focus ticks update the counter without rerendering the calendar or task editor", () => {
  const pluginModule = { exports: {} };
  const loadDependency = createRequire(path.resolve(__dirname, "obsidian-plugin.js"));
  runInNewContext(`${source}\nmodule.exports.View = DailyFlowView;`, {
    module: pluginModule,
    require: (name) => name === "obsidian" ? {
      ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : loadDependency(name)
  });
  const Plugin = pluginModule.exports;
  const ring = new Map();
  const time = { textContent: "25:00", parentElement: { style: { setProperty: (k, v) => ring.set(k, v) } } };
  const rendered = [];
  const leaves = ["calendar", "tasks", "focus"].map((section) => {
    const view = Object.create(Plugin.View.prototype);
    Object.assign(view, {
      section,
      containerEl: { querySelector: () => time },
      currentFocusSnapshot: () => ({ displaySeconds: 1499, activeFocus: { mode: "pomodoro", plannedSeconds: 1500 } }),
      render: () => rendered.push(section)
    });
    return { view };
  });
  const plugin = new Plugin();
  plugin.app = { workspace: { getLeavesOfType: () => leaves } };

  plugin.refreshFocusViews({ timerOnly: true });
  assert.equal(time.textContent, "24:59");
  assert.ok(parseFloat(ring.get("--progress")) > 0);
  assert.deepEqual(rendered, []);

  plugin.refreshFocusViews();
  assert.deepEqual(rendered, ["focus"]);
});
