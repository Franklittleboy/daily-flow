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

test("startup registers the view before slow storage, and unload cancels initialization", async () => {
  const pluginModule = { exports: {} };
  let finish, registered, opened = 0;
  const slow = new Promise(resolve => { finish = resolve; });
  runInNewContext(source, {
    module: pluginModule,
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {}
    } : name === "./vault-store" ? { VaultStore: class {
      open() { opened++; return slow; }
    } } : require(name)
  });
  const plugin = new pluginModule.exports();
  plugin.app = { workspace: { detachLeavesOfType() {}, onLayoutReady() {} } };
  plugin.loadData = async () => ({});
  plugin.registerView = (_, create) => { registered = create; };
  plugin.addRibbonIcon = plugin.addCommand = () => {};
  const start = plugin.onload();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(typeof registered, "function");
  assert.equal(opened, 1);
  assert.equal(plugin.focusTimer, undefined);
  assert.equal(await Promise.race([Promise.resolve(start).then(() => true), new Promise(r => setImmediate(() => r(false)))]), true);
  const view = registered({});
  const root = {};
  view.containerEl = { children: [{}, root] };
  let rendered = false;
  view.render = () => { rendered = true; };
  await view.onOpen();
  assert.match(root.textContent, /正在加载/);
  assert.equal(rendered, false);
  plugin.onunload();
  finish(require("./core").createEmptyData());
  await plugin.ready;
  assert.equal(rendered, false);
  assert.equal(plugin.focusTimer, undefined);
  assert.equal(plugin.calendars, undefined);
});

test("restored views wait for startup changes and stay read-only on a scan failure", async () => {
  const core = require("./core");
  const pluginModule = { exports: {} };
  let fail = false;
  const notices = [];
  const listeners = {};
  runInNewContext(source, {
    module: pluginModule, window: { setInterval() {} },
    document: { body: { classList: { toggle() {} } } },
    require: name => name === "obsidian" ? {
      Platform: {}, ItemView: class {}, Modal: class {}, Plugin: class {}, PluginSettingTab: class {},
      Notice: class { constructor(message) { notices.push(message); } }
    } : name === "./vault-store" ? {
      isRecord: () => true,
      VaultStore: class {
        async open() {
          if (fail) throw Error("读取失败");
          listeners.modify({ path: "DailyFlow/Tasks/test.md" });
          return core.createEmptyData();
        }
        async read(data, changes) {
          assert.ok(changes.has("DailyFlow/Tasks/test.md"));
          return core.createTask(data, { title: "来自同步" });
        }
      }
    } : require(name)
  });
  for (fail of [false, true]) {
    const plugin = new pluginModule.exports();
    plugin.app = { workspace: { onLayoutReady(fn) { fn(); }, getLeavesOfType: () => [] },
      vault: { on(event, fn) { listeners[event] = fn; } }, loadLocalStorage() {} };
    plugin.loadData = async () => ({});
    plugin.register = plugin.registerEvent = plugin.addRibbonIcon = plugin.addCommand = plugin.addSettingTab = () => {};
    plugin.registerView = (_, create) => { plugin.view = create({}); };
    plugin.onload();
    const root = {};
    plugin.view.containerEl = { children: [{}, root] };
    plugin.view.render = () => { root.textContent = plugin.data.tasks[0].title; };
    await plugin.view.onOpen();
    await plugin.ready;
    if (fail) {
      assert.match(root.textContent, /读取失败/);
      assert.equal(plugin.focusTimer, undefined);
      assert.equal(plugin.saved, undefined);
    } else {
      assert.deepEqual(notices, []);
      assert.equal(root.textContent, "来自同步");
      assert.ok(plugin.focusTimer);
    }
  }
});
