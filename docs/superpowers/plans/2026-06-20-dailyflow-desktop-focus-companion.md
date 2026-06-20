# DailyFlow Desktop Focus Companion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an optional Tauri 2 desktop companion that shows a Windows always-on-top focus card and a macOS menu bar timer while preserving DailyFlow as the authoritative focus-session owner.

**Architecture:** Move focus timing from `DailyFlowView` into one plugin-owned timestamp-based controller, then connect it to a Tauri companion over an authenticated loopback WebSocket protocol. The companion owns native presentation and launch-at-login state; the Obsidian plugin owns timer transitions, persistence, task binding, and history.

**Tech Stack:** CommonJS JavaScript, Node's built-in test runner, Obsidian plugin API, Tauri 2, Rust, plain HTML/CSS/JavaScript, loopback WebSocket on `127.0.0.1:47321`.

---

## Execution Rules

- Work only in `/Users/frank/Library/CloudStorage/OneDrive-个人/coding/codex/obsidian/.worktrees/focus-page` on `feature/focus-page`.
- Read `AGENTS.md`, `docs/DAILYFLOW_HANDOFF.md`, and the design spec before editing.
- Preserve any pre-existing uncommitted changes and stop to report them.
- Do not merge sibling feature branches or `feature/release-polish`.
- Do not push, tag, create a GitHub Release, purchase signing credentials, or publish installers.
- Use `superpowers:executing-plans` inline. Do not dispatch subagents unless Frank explicitly authorizes agent delegation.
- Do not claim Windows native behavior is verified from macOS. Windows manual checks require a physical or virtual Windows environment.
- Keep `manifest.json` mobile-compatible. Companion startup must be guarded by `Platform.isDesktopApp`.
- Use the project-root preview command only when Frank asks for preview:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node /Users/frank/Library/CloudStorage/OneDrive-个人/coding/codex/obsidian/scripts/refresh-preview.mjs --branch=feature/focus-page --copy
```

## Target File Map

```text
pnpm-workspace.yaml                         Add companion workspace package.
pnpm-lock.yaml                              Lock companion JavaScript dependencies.
package.json                                Add companion test/build helper scripts.
src/core.js                                 Normalize persisted active focus and companion settings.
src/store.test.js                           Cover schema defaults and active-focus persistence.
src/focus-timer-controller.js               Own timestamp-based focus state and transitions.
src/focus-timer-controller.test.js          Unit-test all focus transitions and persistence failures.
src/focus-companion-protocol.js             Define protocol envelopes, commands, errors, and validation.
src/focus-companion-protocol.test.js        Unit-test protocol validation and revision guards.
src/focus-companion-bridge.js               Connect Obsidian to the companion and dispatch commands.
src/focus-companion-bridge.test.js          Test reconnect, authentication, and launch throttling.
src/obsidian-plugin.js                      Integrate controller, bridge, view, URI pairing, and settings.
src/focus-page.test.js                      Preserve accepted focus UI contract and plugin-owned timer.
src/companion-contract.test.js              Guard companion config and mobile/desktop boundaries.
companion/package.json                      Companion scripts and Tauri JavaScript dependencies.
companion/src/index.html                    Windows card markup.
companion/src/main.js                       Tauri events, controls, and DOM rendering.
companion/src/state.js                      Pure companion state reducer and view model.
companion/src/state.test.js                 Test idle/running/paused/disconnected UI states.
companion/src/styles.css                    Reference-aligned Windows card styling.
companion/src-tauri/Cargo.toml              Rust dependencies and crate metadata.
companion/src-tauri/Cargo.lock              Lock companion Rust dependencies.
companion/src-tauri/build.rs                Standard Tauri build hook.
companion/src-tauri/tauri.conf.json         Native window, bundle, and deep-link configuration.
companion/src-tauri/capabilities/default.json  Minimum Tauri capabilities.
companion/src-tauri/src/main.rs             Tauri application entry point.
companion/src-tauri/src/protocol.rs         Rust protocol structs and authentication validation.
companion/src-tauri/src/server.rs           Loopback WebSocket server and plugin connection state.
companion/src-tauri/src/tray.rs             Windows tray and macOS menu bar behavior.
docs/desktop-companion-verification.md      Native verification matrix and evidence.
```

## Task 0: Preflight and Latest Release Baseline

**Files:**
- Read: `AGENTS.md`
- Read: `docs/DAILYFLOW_HANDOFF.md`
- Read: `docs/superpowers/specs/2026-06-20-dailyflow-desktop-focus-companion-design.md`
- Read: `src/focus-page.test.js`

- [ ] **Step 1: Confirm branch and cleanliness**

Run:

```bash
git status --short --branch
git log -5 --oneline --decorate
git tag --list --sort=-version:refname | head -5
```

Expected: branch is `feature/focus-page`; only plan-tracking edits made by the executing agent may be present. Stop if unrelated changes exist.

- [ ] **Step 2: Sync the feature worktree to the latest published tag**

The branch does not currently contain `0.6.0`, so run the repository-owned sync script before editing shared production files:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node /Users/frank/Library/CloudStorage/OneDrive-个人/coding/codex/obsidian/scripts/sync-feature-base.mjs --branch=feature/focus-page --verify
```

Expected: the script reports the latest published tag as the base, currently `0.6.0`, preserves `src/focus-page.test.js`, and finishes verification. If it reports conflicts or a dirty worktree, stop and report the exact files rather than resolving unrelated behavior silently.

- [ ] **Step 3: Reconfirm the focus contract**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-page.test.js
```

Expected: the accepted focus contract passes before feature work begins.

## Task 1: Scaffold and Prove the Tauri Boundary

**Files:**
- Create: `src/companion-contract.test.js`
- Create: `companion/package.json`
- Create: `companion/src/index.html`
- Create: `companion/src/main.js`
- Create: `companion/src/styles.css`
- Create: `companion/src-tauri/Cargo.toml`
- Create: `companion/src-tauri/build.rs`
- Create: `companion/src-tauri/tauri.conf.json`
- Create: `companion/src-tauri/capabilities/default.json`
- Create: `companion/src-tauri/src/main.rs`
- Modify: `pnpm-workspace.yaml`
- Modify: `package.json`

- [ ] **Step 1: Check native prerequisites without installing anything silently**

Run:

```bash
rustc --version
cargo --version
pnpm --version
xcode-select -p
```

Expected on macOS: Rust stable, Cargo, pnpm, and Xcode Command Line Tools are available. In the current environment Rust and Cargo are absent, so request permission before installing them; request the same permission if pnpm is absent. On Windows, require Rust stable, pnpm, Microsoft C++ Build Tools, and WebView2. Record missing prerequisites verbatim.

- [ ] **Step 2: Write the failing companion contract test**

Create `src/companion-contract.test.js`:

```js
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
```

- [ ] **Step 3: Run it and confirm the missing scaffold fails**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/companion-contract.test.js
```

Expected: FAIL because `companion/src-tauri/tauri.conf.json` does not exist.

- [ ] **Step 4: Create the minimal Tauri project**

Use Tauri 2 with these invariant configuration values in `companion/src-tauri/tauri.conf.json`:

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "DailyFlow Companion",
  "version": "0.1.0",
  "identifier": "com.dailyflow.companion",
  "build": {
    "frontendDist": "../src"
  },
  "app": {
    "withGlobalTauri": true,
    "windows": [
      {
        "label": "focus",
        "title": "DailyFlow Companion",
        "width": 320,
        "height": 112,
        "visible": false,
        "decorations": false,
        "resizable": false,
        "alwaysOnTop": true,
        "skipTaskbar": true,
        "center": true
      }
    ]
  },
  "bundle": {
    "active": true,
    "targets": "all"
  },
  "plugins": {
    "deep-link": {
      "desktop": {
        "schemes": ["dailyflow-companion"]
      }
    }
  }
}
```

`companion/src-tauri/Cargo.toml` must declare the stable Tauri 2 major line and these crates:

```toml
[package]
name = "dailyflow-companion"
version = "0.1.0"
description = "DailyFlow desktop focus companion"
edition = "2021"

[build-dependencies]
tauri-build = { version = "2", features = [] }

[dependencies]
futures-util = "0.3"
rand = "0.9"
serde = { version = "1", features = ["derive"] }
serde_json = "1"
tauri = { version = "2", features = ["tray-icon"] }
tauri-plugin-autostart = "2"
tauri-plugin-deep-link = "2"
tokio = { version = "1", features = ["macros", "net", "rt-multi-thread", "sync", "time"] }
tokio-tungstenite = "0.28"
```

Use the standard build hook in `companion/src-tauri/build.rs`:

```rust
fn main() {
    tauri_build::build()
}
```

Create `companion/src-tauri/capabilities/default.json`:

```json
{
  "$schema": "../gen/schemas/desktop-schema.json",
  "identifier": "default",
  "description": "DailyFlow Companion desktop capability",
  "windows": ["focus"],
  "permissions": [
    "core:default",
    "autostart:default",
    "deep-link:default"
  ]
}
```

The initial `main.rs` must only start a Tauri builder with the autostart and deep-link plugins. Do not add timer authority to Rust:

```rust
use tauri_plugin_autostart::MacosLauncher;

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .plugin(tauri_plugin_deep_link::init())
        .run(tauri::generate_context!())
        .expect("failed to run DailyFlow Companion");
}
```

- [ ] **Step 5: Add workspace scripts**

Add `packages: ["companion"]` to `pnpm-workspace.yaml` while preserving `allowBuilds.esbuild`. Add root scripts:

```json
{
  "companion:test": "node --test companion/src/*.test.js",
  "companion:dev": "pnpm --dir companion tauri dev",
  "companion:build": "pnpm --dir companion tauri build"
}
```

Create `companion/package.json`:

```json
{
  "name": "dailyflow-companion",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test src/*.test.js",
    "tauri": "tauri",
    "dev": "tauri dev",
    "build": "tauri build"
  },
  "devDependencies": {
    "@tauri-apps/cli": "^2.0.0",
    "lucide-static": "^0.468.0"
  }
}
```

The frontend uses `window.__TAURI__` from `withGlobalTauri: true`, so do not add a bundler or unused JavaScript API packages. Copy only the required Lucide pause, play, ellipsis, and close assets into `companion/src/assets/` and preserve the Lucide license notice.

Create the scaffold `companion/src/index.html`:

```html
<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>DailyFlow Companion</title>
    <link rel="stylesheet" href="styles.css">
  </head>
  <body>
    <main id="app">DailyFlow Companion</main>
    <script type="module" src="main.js"></script>
  </body>
</html>
```

Create `companion/src/main.js` with `document.documentElement.dataset.platform = navigator.platform;` and create `companion/src/styles.css` with only body margin, system font, and transparent background. Task 7 replaces this scaffold with the tested card.

Install and lock workspace dependencies:

```bash
pnpm install
```

Expected: `pnpm-lock.yaml` includes the `companion` importer and Cargo creates `companion/src-tauri/Cargo.lock` during the first native check.

- [ ] **Step 6: Verify the scaffold before native expansion**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/companion-contract.test.js
cargo check --manifest-path companion/src-tauri/Cargo.toml
```

Expected: contract test passes and Cargo exits 0. If dependency APIs differ within Tauri 2, adjust only generated/native adapter code while preserving the design contract.

- [ ] **Step 7: Commit the boundary spike**

```bash
git add pnpm-workspace.yaml pnpm-lock.yaml package.json src/companion-contract.test.js companion
git commit -m "chore: scaffold focus companion"
```

## Task 2: Persist Active Focus State

**Files:**
- Modify: `src/core.js`
- Modify: `src/store.test.js`

- [ ] **Step 1: Add failing schema tests**

Append tests asserting:

```js
test("focus companion settings and active focus have safe defaults", () => {
  const data = normalizeData({});
  assert.equal(data.activeFocus, null);
  assert.equal(data.settings.focusCompanionEnabled, true);
  assert.equal(data.settings.focusCompanionToken, "");
});

test("normalizeData preserves a valid active focus snapshot", () => {
  const data = normalizeData({
    activeFocus: {
      sessionId: "focus-active-1",
      mode: "pomodoro",
      status: "paused",
      taskId: null,
      taskTitle: "自由专注",
      startedAt: "2026-06-20T01:00:00.000Z",
      pausedAt: "2026-06-20T01:10:00.000Z",
      pausedSeconds: 12,
      plannedSeconds: 1500,
      revision: 2,
      updatedAt: "2026-06-20T01:10:00.000Z"
    }
  });
  assert.equal(data.activeFocus.sessionId, "focus-active-1");
  assert.equal(data.activeFocus.status, "paused");
  assert.equal(data.activeFocus.plannedSeconds, 1500);
});
```

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/store.test.js
```

Expected: FAIL because the new defaults and `activeFocus` normalization do not exist.

- [ ] **Step 3: Implement strict normalization**

Add defaults:

```js
focusCompanionEnabled: true,
focusCompanionToken: ""
```

Add `normalizeActiveFocus(value)` that returns `null` unless all of these are valid: non-empty `sessionId`; supported `mode` and `status`; parseable `startedAt` and `updatedAt`; positive integer `plannedSeconds`; non-negative integer `pausedSeconds`; positive integer `revision`; and `pausedAt` present only for paused state. Normalize task fields without inventing a task ID.

Include `activeFocus` in `createEmptyData()` and `normalizeData()`. Preserve the new settings in `cloneSettings()` and `normalizeSettings()`.

- [ ] **Step 4: Verify green and regressions**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/store.test.js src/focus-page.test.js
```

Expected: both files pass.

- [ ] **Step 5: Commit schema support**

```bash
git add src/core.js src/store.test.js
git commit -m "feat: persist active focus state"
```

## Task 3: Build the Timestamp-Based Focus Controller

**Files:**
- Create: `src/focus-timer-controller.js`
- Create: `src/focus-timer-controller.test.js`

- [ ] **Step 1: Write failing transition tests**

Create tests using fixed dates and injected persistence functions. Cover this exact sequence:

```js
const controller = new FocusTimerController({
  activeFocus: null,
  defaultFocusMinutes: 25,
  now: () => new Date("2026-06-20T01:00:00.000Z"),
  createId: () => "focus-active-1",
  persistActiveFocus: async (activeFocus) => persisted.push(activeFocus),
  recordSession: async (session) => sessions.push(session)
});

await controller.start({ mode: "pomodoro", taskId: null, taskTitle: "自由专注" });
assert.equal(controller.snapshot().displaySeconds, 1500);
await controller.pause(new Date("2026-06-20T01:10:00.000Z"));
await controller.resume(new Date("2026-06-20T01:15:00.000Z"));
assert.equal(controller.snapshot(new Date("2026-06-20T01:20:00.000Z")).displaySeconds, 600);
await controller.end(false, new Date("2026-06-20T01:20:00.000Z"));
assert.equal(sessions.length, 1);
assert.equal(sessions[0].actualMinutes, 15);
```

Also test stopwatch derivation, restore of a paused session, automatic completion exactly once, invalid transitions, stale session/revision guards, and persistence rejection retaining the old state.

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-timer-controller.test.js
```

Expected: FAIL because the controller module does not exist.

- [ ] **Step 3: Implement the controller API**

Export exactly:

```js
module.exports = {
  FocusTimerController,
  activeSeconds,
  displaySeconds,
  formatSeconds,
  isPomodoroComplete
};
```

`FocusTimerController` must provide:

```js
subscribe(listener)
snapshot(now)
start(input, now)
pause(now, expected)
resume(now, expected)
end(completed, now, expected)
tick(now)
destroy()
```

All state-changing methods persist first, assign the new in-memory state only after persistence succeeds, increment `revision`, and notify subscribers after success. `end()` calls `recordSession()` before clearing active state. `tick()` only auto-ends a completed pomodoro and uses an in-flight guard to prevent duplicate history.

- [ ] **Step 4: Verify controller behavior**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-timer-controller.test.js
```

Expected: all controller tests pass with deterministic timestamps.

- [ ] **Step 5: Commit the controller**

```bash
git add src/focus-timer-controller.js src/focus-timer-controller.test.js
git commit -m "feat: add persistent focus timer controller"
```

## Task 4: Move the Focus Page onto the Plugin Controller

**Files:**
- Modify: `src/obsidian-plugin.js`
- Modify: `src/focus-page.test.js`

- [ ] **Step 1: Extend the focus-page contract before production edits**

Keep every existing assertion and add:

```js
assert.match(source, /new FocusTimerController/);
assert.match(source, /this\.plugin\.focusTimer/);
assert.doesNotMatch(source, /this\.focus\.intervalId/);
```

- [ ] **Step 2: Verify the new contract fails**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-page.test.js
```

Expected: FAIL because the view still owns timer state.

- [ ] **Step 3: Construct one controller in `DailyFlowPlugin.onload()`**

Import `FocusTimerController`. Construct it after `loadData()` with callbacks that:

- Persist `activeFocus` through `setDailyData()`.
- Create focus history through `core.createFocusSession()` in one save.
- Resolve `taskTitle` from the current task list before start.
- Use the configured default focus minutes.

Start one plugin-level one-second interval that calls `tick(new Date())` and broadcasts snapshots. Register its cleanup with the plugin lifecycle.

- [ ] **Step 4: Replace view-owned state and intervals**

Remove the constructor's `this.focus` object and the view-owned `startFocusInterval()` and `stopFocusInterval()` methods. Subscribe in `onOpen()` and unsubscribe in `onClose()` without ending focus.

Update rendering and event handlers to use:

```js
const focus = this.plugin.focusTimer.snapshot();
await this.plugin.focusTimer.start({ mode, taskId, taskTitle });
await this.plugin.focusTimer.pause();
await this.plugin.focusTimer.resume();
await this.plugin.focusTimer.end(false);
```

Changing mode is allowed only while idle. Task selection updates the view's pending selection while idle and is copied into the controller on start. Preserve the current Chinese labels, layout classes, task binding, history rendering, and `自由专注` behavior.

- [ ] **Step 5: Verify focus integration**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-timer-controller.test.js src/focus-page.test.js src/store.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
```

Expected: all selected tests pass and syntax check exits 0.

- [ ] **Step 6: Commit plugin ownership**

```bash
git add src/obsidian-plugin.js src/focus-page.test.js
git commit -m "feat: keep focus timer alive outside the view"
```

## Task 5: Define and Validate the Companion Protocol

**Files:**
- Create: `src/focus-companion-protocol.js`
- Create: `src/focus-companion-protocol.test.js`

- [ ] **Step 1: Write failing protocol tests**

Test envelopes for `hello`, `request-state`, `state`, `pause`, `resume`, `end`, `open-dailyflow`, `request-settings`, `set-autostart`, `autostart-status`, `show-widget`, and `command-result`. Include malformed JSON, wrong protocol version, missing request ID, stale session ID, and stale revision.

Use assertions such as:

```js
assert.deepEqual(parseMessage(JSON.stringify({
  protocolVersion: 1,
  type: "pause",
  requestId: "request-1",
  payload: { sessionId: "focus-active-1", revision: 3 }
})), {
  ok: true,
  message: {
    protocolVersion: 1,
    type: "pause",
    requestId: "request-1",
    payload: { sessionId: "focus-active-1", revision: 3 }
  }
});
```

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-companion-protocol.test.js
```

Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the exact protocol surface**

Export:

```js
const PROTOCOL_VERSION = 1;
const COMPANION_PORT = 47321;
const ERROR_CODES = Object.freeze([
  "unauthorized",
  "unsupported_protocol",
  "invalid_message",
  "no_active_session",
  "session_mismatch",
  "revision_mismatch",
  "invalid_transition",
  "persistence_failed"
]);

module.exports = {
  PROTOCOL_VERSION,
  COMPANION_PORT,
  ERROR_CODES,
  createEnvelope,
  parseMessage,
  validateExpectedState,
  reconnectDelay
};
```

`reconnectDelay(attempt)` returns `1000`, `2000`, `5000`, `10000`, then `30000` for all later attempts. Validation must return stable error codes and never throw on remote input.

- [ ] **Step 4: Verify green**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-companion-protocol.test.js
```

Expected: all protocol tests pass.

- [ ] **Step 5: Commit the protocol**

```bash
git add src/focus-companion-protocol.js src/focus-companion-protocol.test.js
git commit -m "feat: define focus companion protocol"
```

## Task 6: Connect Obsidian to the Companion

**Files:**
- Create: `src/focus-companion-bridge.js`
- Create: `src/focus-companion-bridge.test.js`
- Modify: `src/obsidian-plugin.js`

- [ ] **Step 1: Write bridge tests with fakes**

Use injected `WebSocket`, timer, and `openExternal` fakes. Verify:

- The first message is authenticated `hello`.
- A controller update sends a full `state` snapshot.
- Valid pause/resume/end commands call the controller with expected session and revision.
- Stale commands receive `command-result` followed by current `state`.
- Failed connections use 1/2/5/10/30-second delays.
- `launchForFocus()` invokes `dailyflow-companion://show` at most once per focus start.
- `destroy()` closes the socket and cancels reconnect timers.

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-companion-bridge.test.js
```

Expected: FAIL because the bridge does not exist.

- [ ] **Step 3: Implement `FocusCompanionBridge`**

Constructor dependencies:

```js
new FocusCompanionBridge({
  controller,
  token,
  pluginVersion,
  WebSocketImpl,
  openExternal,
  activateFocusView,
  setTimeoutImpl,
  clearTimeoutImpl,
  onStatus
});
```

Public methods:

```js
connect()
disconnect()
launchForFocus(sessionId)
requestSettings()
setLaunchAtLogin(enabled)
destroy()
```

The bridge connects only to `ws://127.0.0.1:47321`, sends no state before authenticated hello succeeds, parses all remote input through the protocol module, and reports status as `connected`, `disconnected`, `not-installed`, or `update-required`.

- [ ] **Step 4: Integrate desktop lifecycle and pairing**

In `obsidian-plugin.js`:

- Import `Platform` and `openExternal` from `obsidian`.
- Register `dailyflow-companion-pair` with `registerObsidianProtocolHandler`.
- Accept only a 64-character lowercase hexadecimal token.
- Replace an existing token only after explicit confirmation through an Obsidian modal.
- Exclude `focusCompanionToken` from clipboard/export output and cover that rule with a contract assertion.
- Construct the bridge only when `Platform.isDesktopApp` and `focusCompanionEnabled` are true.
- Starting focus calls `launchForFocus(sessionId)` after the controller start succeeds.
- Mobile never opens a custom protocol or a WebSocket.

- [ ] **Step 5: Verify bridge and plugin**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-companion-protocol.test.js src/focus-companion-bridge.test.js src/focus-page.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/focus-companion-bridge.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
```

Expected: tests pass and syntax checks exit 0.

- [ ] **Step 6: Commit the plugin bridge**

```bash
git add src/focus-companion-bridge.js src/focus-companion-bridge.test.js src/obsidian-plugin.js
git commit -m "feat: connect DailyFlow to focus companion"
```

## Task 7: Build the Companion State Model and Card UI

**Files:**
- Create: `companion/src/state.js`
- Create: `companion/src/state.test.js`
- Modify: `companion/src/index.html`
- Modify: `companion/src/main.js`
- Modify: `companion/src/styles.css`

- [ ] **Step 1: Write failing state reducer tests**

Test `idle`, `running`, `paused`, `disconnected`, and `update-required`. Assert monospaced `MM:SS`, progress clamping, task-title fallback, and disabled controls while disconnected.

Required exports:

```js
export {
  INITIAL_STATE,
  formatSeconds,
  reduceCompanionState,
  selectViewModel
};
```

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test companion/src/state.test.js
```

Expected: FAIL because `state.js` does not exist.

- [ ] **Step 3: Implement the reducer and view model**

The reducer accepts only already-validated native events. `selectViewModel()` returns:

```js
{
  connectionLabel: "已连接",
  taskTitle: "自由专注",
  timeText: "25:00",
  progress: 0,
  primaryAction: "pause",
  primaryLabel: "暂停",
  controlsDisabled: false,
  active: true
}
```

Use `Math.max`/`Math.min` to clamp progress to `0..1`. Do not count time locally; render snapshots received from the plugin.

- [ ] **Step 4: Build the Windows card DOM**

Use semantic buttons and these stable selectors:

```html
<main class="focus-card" data-tauri-drag-region>
  <button class="focus-progress" data-action="primary" aria-label="暂停"></button>
  <section class="focus-summary" data-tauri-drag-region>
    <div class="focus-task"></div>
    <div class="focus-time"></div>
    <div class="focus-status"></div>
  </section>
  <button class="focus-more" data-action="menu" aria-label="更多"><img src="assets/ellipsis.svg" alt=""></button>
  <button class="focus-close" data-action="hide" aria-label="隐藏"><img src="assets/x.svg" alt=""></button>
</main>
```

Use the copied Lucide assets for pause, play, ellipsis, and close controls. Use the supplied TickTick reference for spacing and hierarchy. The production CSS must be a `320 x 112` white card with compact typography, blue accent, restrained shadow, rounded corners, one-line task truncation, and visible keyboard focus.

- [ ] **Step 5: Bind controls to Tauri commands**

`main.js` listens for native `companion-state` events, updates the DOM from `selectViewModel()`, and invokes native commands for pause/resume/end/open/hide/autostart/quit. No DOM handler mutates timer state directly.

- [ ] **Step 6: Verify UI state logic**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test companion/src/state.test.js
```

Expected: all companion state tests pass.

- [ ] **Step 7: Commit companion UI state**

```bash
git add companion/src
git commit -m "feat: render focus companion states"
```

## Task 8: Implement the Native WebSocket and Pairing Layer

**Files:**
- Create: `companion/src-tauri/src/protocol.rs`
- Create: `companion/src-tauri/src/server.rs`
- Modify: `companion/src-tauri/src/main.rs`

- [ ] **Step 1: Write Rust protocol tests first**

In `protocol.rs`, add `#[cfg(test)]` tests for:

- Valid authenticated hello.
- Wrong token returns `unauthorized`.
- Wrong version returns `unsupported_protocol`.
- Invalid JSON returns `invalid_message`.
- The listener address parses exactly as `127.0.0.1:47321`.

- [ ] **Step 2: Verify red**

Run:

```bash
cargo test --manifest-path companion/src-tauri/Cargo.toml protocol
```

Expected: FAIL until protocol types and validation exist.

- [ ] **Step 3: Implement Rust envelopes and token storage**

Use Serde structs with camelCase JSON fields matching the JavaScript protocol. Generate 32 random bytes on first launch and encode exactly 64 lowercase hexadecimal characters. Store the token in the Tauri app configuration directory with owner-only access where supported.

- [ ] **Step 4: Implement the loopback server**

`server.rs` must:

- Bind only `TcpListener::bind((Ipv4Addr::LOCALHOST, 47321))`.
- Accept one authenticated DailyFlow vault at a time.
- Require `hello` as the first message.
- Emit validated plugin messages to the Tauri frontend.
- Provide a channel for native UI and tray commands back to the plugin.
- Mark the UI disconnected immediately when the socket closes.
- Never derive timer history or accept LAN connections.

- [ ] **Step 5: Register both protocol directions**

- `dailyflow-companion://show` launches or reveals the installed companion.
- The Pair with DailyFlow action opens `obsidian://dailyflow-companion-pair?token=<64-hex-token>`.
- Re-pairing a different vault requires confirmation in Obsidian.

- [ ] **Step 6: Verify Rust and JavaScript protocol agreement**

Run:

```bash
cargo test --manifest-path companion/src-tauri/Cargo.toml
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/focus-companion-protocol.test.js src/focus-companion-bridge.test.js companion/src/state.test.js
```

Expected: both Rust and JavaScript suites pass.

- [ ] **Step 7: Commit the native bridge**

```bash
git add companion/src-tauri/src
git commit -m "feat: add authenticated companion bridge"
```

## Task 9: Complete Windows Native Behavior

**Files:**
- Modify: `companion/src-tauri/src/main.rs`
- Create: `companion/src-tauri/src/tray.rs`
- Modify: `companion/src-tauri/tauri.conf.json`
- Modify: `companion/src/main.js`
- Modify: `companion/src/styles.css`

- [ ] **Step 1: Add Rust tests for position clamping helpers**

Extract a pure helper that clamps a saved `x`, `y`, `width`, and `height` into a monitor work area. Test negative coordinates, removed secondary monitors, and already-valid positions.

- [ ] **Step 2: Implement Windows window policy**

On Windows only:

- Keep the focus window always on top.
- Keep it out of the taskbar.
- Show it for start/resume unless hidden for the current `sessionId`.
- Hide it for idle or the close action.
- Persist its position after drag/move.
- Clamp invalid saved positions on launch.
- Keep a notification-area icon available after the card is hidden.
- Treat Quit companion as process exit without sending End focus.

- [ ] **Step 3: Implement the Windows tray menu**

Menu items: Show focus card, Pause/Resume, End focus, Open DailyFlow, Launch at login, Quit companion. Disable timer actions while disconnected or idle.

- [ ] **Step 4: Run automated checks**

```bash
cargo test --manifest-path companion/src-tauri/Cargo.toml
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test companion/src/state.test.js src/companion-contract.test.js
```

Expected: all automated checks pass.

- [ ] **Step 5: Run Windows manual checks on Windows**

Verify and record evidence that the card stays above Notepad, a browser, and File Explorer; drags across monitors; returns on-screen after monitor removal; stays out of the taskbar; remains controllable from the notification area; and does not end focus when hidden or quit.

- [ ] **Step 6: Commit Windows behavior**

```bash
git add companion/src companion/src-tauri
git commit -m "feat: add Windows focus widget"
```

## Task 10: Complete macOS Menu Bar Behavior

**Files:**
- Modify: `companion/src-tauri/src/main.rs`
- Modify: `companion/src-tauri/src/tray.rs`
- Create: `companion/src-tauri/icons/FocusTemplate.png`
- Create: `companion/src-tauri/icons/FocusTemplate@2x.png`

- [ ] **Step 1: Prepare real template assets**

Use the `imagegen` skill to create a real source asset rather than a text glyph, CSS drawing, or placeholder. Produce monochrome macOS template images at 16x16 and 32x32@2x with the required `Template` filename convention. Inspect both files at original resolution and confirm transparency and retina sharpness before use.

- [ ] **Step 2: Implement menu bar presentation**

On macOS only:

- Run without a normal Dock window.
- Show the template icon while idle.
- Show the template icon plus monospaced `MM:SS` while active.
- Update the native menu once per plugin snapshot.
- Provide task title, status/time, Pause/Resume, End focus, Open DailyFlow, Launch at login, and Quit.
- Return to idle icon after end.
- Show `DailyFlow 未连接` and disable timer actions after disconnect.

- [ ] **Step 3: Run automated checks**

```bash
cargo test --manifest-path companion/src-tauri/Cargo.toml
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test companion/src/state.test.js src/companion-contract.test.js
```

Expected: all automated checks pass.

- [ ] **Step 4: Run macOS manual checks**

Verify the title matches the supplied reference, digits do not visibly jump width, idle removes the time, controls synchronize within one second, Quit does not end focus, and the app does not show an unwanted normal window or Dock icon.

- [ ] **Step 5: Commit macOS behavior**

```bash
git add companion/src-tauri
git commit -m "feat: add macOS menu bar focus timer"
```

## Task 11: Add User-Controlled Launch at Login and Settings

**Files:**
- Modify: `src/obsidian-plugin.js`
- Modify: `src/store.test.js`
- Modify: `src/companion-contract.test.js`
- Modify: `companion/src-tauri/src/main.rs`
- Modify: `companion/src-tauri/src/tray.rs`

- [ ] **Step 1: Add failing settings contract assertions**

Add a second contract test that defines `const source = read("src/obsidian-plugin.js");` and requires these strings and guards:

```js
assert.match(source, /Enable desktop focus companion/);
assert.match(source, /Launch at login/);
assert.match(source, /Open companion/);
assert.match(source, /Pair companion/);
assert.match(source, /Platform\.isDesktopApp/);
```

- [ ] **Step 2: Verify red**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/companion-contract.test.js src/store.test.js
```

Expected: FAIL until settings are present.

- [ ] **Step 3: Implement settings behavior**

Add a desktop-only settings section:

- Enable desktop focus companion, persisted by DailyFlow and default on.
- Connection status from the bridge.
- Launch at login, disabled unless connected and changed only after companion confirmation.
- Open companion, calling `dailyflow-companion://show` once.
- Pair companion guidance when no token exists.

When companion support is disabled, disconnect immediately and suppress on-demand launch without changing the OS launch-at-login choice.

- [ ] **Step 4: Implement native autostart authority**

Use the Tauri autostart plugin. Default to disabled on first install. `set-autostart` must call the native enable/disable API, re-read native status, and return `autostart-status`; never report the requested value before confirmation. Expose the same checked state in Windows and macOS native menus.

- [ ] **Step 5: Verify settings and mobile fallback**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/*.test.js companion/src/*.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
cargo test --manifest-path companion/src-tauri/Cargo.toml
```

Expected: all automated checks pass. Confirm `manifest.json` still has `isDesktopOnly: false` and mobile never opens a socket or custom URL.

- [ ] **Step 6: Commit settings and resilience**

```bash
git add src companion/src-tauri
git commit -m "feat: add focus companion settings"
```

## Task 12: End-to-End Verification and Handoff

**Files:**
- Create: `docs/desktop-companion-verification.md`
- Modify: `docs/DAILYFLOW_HANDOFF.md`

- [ ] **Step 1: Run the complete plugin verification**

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/*.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/build.mjs
```

Expected: all tests pass, syntax check exits 0, and the plugin build succeeds.

- [ ] **Step 2: Run the complete companion verification**

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test companion/src/*.test.js
cargo test --manifest-path companion/src-tauri/Cargo.toml
cargo check --manifest-path companion/src-tauri/Cargo.toml
```

Expected: all companion JavaScript and Rust checks pass.

- [ ] **Step 3: Build unsigned local artifacts on each operating system**

Run on macOS and Windows separately:

```bash
pnpm --dir companion tauri build
```

Expected: each OS produces its own unsigned local installer/application artifact. Do not claim the Windows build from a macOS-only build.

- [ ] **Step 4: Record the native evidence matrix**

`docs/desktop-companion-verification.md` must record date, OS version, artifact identifier, and pass/fail evidence for:

- On-demand launch with launch at login off.
- Launch at login on and off.
- Windows always-on-top, taskbar exclusion, dragging, multi-monitor clamping, hide, tray, and quit.
- macOS menu title, native menu controls, idle state, no normal Dock window, and quit.
- Pause/resume/end synchronization under one second.
- Obsidian view close/reopen and plugin reload recovery.
- Disconnect and protocol mismatch states.
- Exactly one history entry on automatic and manual end.
- Mobile fallback.

Use this exact result shape for every row; omit no row and write `NOT RUN` rather than guessing:

```markdown
| Platform | Check | Result | Evidence |
| --- | --- | --- | --- |
```

- [ ] **Step 5: Update the handoff narrowly**

Document the companion's implementation status, installation prerequisites, commands, remaining unsigned-build warnings, and exact native checks that were or were not run. Do not alter preview or release rules.

- [ ] **Step 6: Run final diff and scope checks**

```bash
git status --short --branch
git diff --check
git diff --stat 0.6.0...HEAD
git log --oneline --decorate 0.6.0..HEAD
```

Expected: only focus companion, focus timer, tests, and handoff files changed. No sibling feature work or release metadata is included.

- [ ] **Step 7: Commit verification documentation**

```bash
git add docs/desktop-companion-verification.md docs/DAILYFLOW_HANDOFF.md
git commit -m "docs: record focus companion verification"
```

## Completion Gate

ChatGPT 5.4 may report implementation complete only when:

- Every automated command above has fresh passing output.
- macOS native checks are recorded from macOS.
- Windows native checks are recorded from Windows.
- Any unperformed native check is reported as unverified, not inferred.
- The worktree is clean and all implementation commits remain local.
- Frank has not been asked to push, tag, publish, or create a Release.

If Windows hardware or a Windows VM is unavailable, stop with implementation complete only at the automated/compile level and explicitly label Windows visual and always-on-top behavior as pending manual verification.
