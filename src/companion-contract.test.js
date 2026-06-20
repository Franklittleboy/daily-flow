const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

test("desktop companion keeps the required native boundary", () => {
  const config = JSON.parse(read("companion/src-tauri/tauri.conf.json"));
  const cargo = read("companion/src-tauri/Cargo.toml");

  assert.equal(config.identifier, "com.dailyflow.companion");
  assert.equal(config.app.windows[0].alwaysOnTop, true);
  assert.equal(config.app.windows[0].skipTaskbar, true);
  assert.match(cargo, /tauri-plugin-autostart/);
  assert.match(cargo, /tauri-plugin-deep-link/);
});
