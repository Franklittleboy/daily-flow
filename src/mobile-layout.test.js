const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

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
