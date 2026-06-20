# DailyFlow Desktop Focus Companion Design

**Date:** 2026-06-20

**Status:** Approved architecture; written specification pending user review

## Summary

DailyFlow will gain an optional desktop companion application for system-level focus visibility. On Windows, the companion shows a small always-on-top focus card. On macOS, it shows the current countdown in the menu bar. The existing Obsidian plugin remains the owner of focus sessions and history.

The companion is optional. DailyFlow's current focus page must continue to work when the companion is not installed, not running, disconnected, or disabled.

## Goals

- Show a draggable always-on-top focus card on Windows.
- Show a focus icon and `MM:SS` title in the macOS menu bar.
- Keep start, pause, resume, and end state synchronized with the Obsidian focus page.
- Let the user enable or disable launch at login from the companion and view the same setting in DailyFlow.
- Automatically launch an installed companion when a focus session starts, even if launch at login is disabled.
- Persist active focus state so switching views or reloading the DailyFlow view does not lose the timer.
- Preserve the accepted focus page, task binding, focus history, and active-time accounting.
- Keep all communication local to the user's computer.

## Non-Goals

The first release will not:

- Continue or control a focus session after Obsidian has exited.
- Synchronize across computers or mobile devices.
- Use a cloud service or require an account.
- Add Linux support.
- Add automatic companion updates.
- Add code signing, macOS notarization, or store distribution to the proof-of-concept phase.
- Replace the existing DailyFlow focus page.
- Add new focus modes, sounds, break scheduling, or focus statistics.

## Selected Approach

Build one cross-platform companion with Tauri 2 and a small HTML/CSS/JavaScript interface.

Tauri is preferred over Electron because the companion should remain lightweight while Obsidian already runs its own Electron process. It is preferred over separate Swift and Windows-native applications because one shared application is sufficient for the first version and avoids maintaining two implementations.

The implementation will use:

- Tauri 2 for native windows, tray behavior, packaging, and application lifecycle.
- Tauri's autostart plugin for the user-controlled launch-at-login setting.
- A loopback WebSocket connection for real-time plugin-to-companion state and commands.
- A registered `dailyflow-companion://show` URL protocol for on-demand startup.
- Plain JavaScript and CSS for the companion interface, matching this repository's current frontend style.

## System Boundary

### Obsidian Plugin

The plugin owns:

- The active focus state.
- Timer state transitions.
- Task binding.
- Focus completion and history creation.
- Persisting active focus state in plugin data.
- Validating commands received from the companion.
- Rendering the existing focus page.

### Desktop Companion

The companion owns:

- The Windows always-on-top card.
- The macOS menu bar item and menu.
- Launch-at-login registration.
- Remembering Windows card position and visibility preference.
- Displaying the latest plugin state.
- Sending user commands to the plugin.

The companion does not create focus-history records or make authoritative timer transitions by itself.

### Connection Rule

The first version requires Obsidian and the DailyFlow plugin to remain running. If the connection is lost, the companion displays a disconnected state and disables pause, resume, and end commands. It must not invent progress, complete a session, or write focus history.

## Repository Layout

The implementation should add focused modules without restructuring unrelated DailyFlow code:

```text
companion/
  package.json
  src/
    index.html
    main.js
    styles.css
    state.js
  src-tauri/
    Cargo.toml
    capabilities/default.json
    icons/
    src/main.rs
    tauri.conf.json
src/
  focus-companion-bridge.js
  focus-companion-bridge.test.js
  focus-timer-controller.js
  focus-timer-controller.test.js
  focus-page.test.js
  core.js
  obsidian-plugin.js
```

Responsibilities:

- `focus-timer-controller.js`: pure focus state transitions and time derivation.
- `focus-companion-bridge.js`: loopback connection, authentication, message validation, and reconnection.
- `companion/src/state.js`: pure companion state reducer and display formatting.
- `companion/src/main.js`: window DOM events and calls to Tauri commands.
- `companion/src-tauri/src/main.rs`: native tray, window, URL protocol, autostart, and WebSocket server lifecycle.

The implementation plan may adjust generated Tauri filenames to match the installed Tauri 2 scaffold, but it must preserve these ownership boundaries.

## Focus State Model

The current timer lives inside `DailyFlowView` and increments counters once per second. It must move to a plugin-owned controller and use timestamps so view lifecycle and delayed intervals do not change the result.

The persisted `activeFocus` value is either `null` or:

```json
{
  "sessionId": "focus-active-unique-id",
  "mode": "pomodoro",
  "status": "running",
  "taskId": "task-id-or-null",
  "taskTitle": "Task title or 自由专注",
  "startedAt": "2026-06-20T01:00:00.000Z",
  "pausedAt": null,
  "pausedSeconds": 0,
  "plannedSeconds": 1500,
  "revision": 1,
  "updatedAt": "2026-06-20T01:00:00.000Z"
}
```

Allowed values:

- `mode`: `pomodoro` or `stopwatch`.
- `status`: `running` or `paused`. Idle is represented by `activeFocus: null`.
- `taskId`: a task ID or `null`.
- `taskTitle`: a snapshot used for display; task history continues to use `taskId`.
- `revision`: an integer incremented after every accepted state-changing command.

Derived values are not persisted:

- Pomodoro remaining seconds.
- Stopwatch elapsed seconds.
- Formatted display text.
- Progress percentage.

For a running session, active seconds are:

```text
max(0, now - startedAt - pausedSeconds)
```

For a paused session, `pausedAt` is used instead of `now`. Pomodoro remaining seconds are `max(0, plannedSeconds - activeSeconds)`. Stopwatch display is `activeSeconds`.

The controller must receive `now` as an argument for deterministic unit tests.

## State Transitions

### Start

- Valid only when `activeFocus` is `null`.
- Creates a new `sessionId`.
- Copies the current task ID and title.
- Sets `startedAt` and `updatedAt` to `now`.
- Sets `status` to `running`, `pausedAt` to `null`, and `pausedSeconds` to `0`.
- Sets `plannedSeconds` from the configured default for pomodoro mode.

### Pause

- Valid only when status is `running`.
- Sets status to `paused` and `pausedAt` to `now`.
- Increments `revision`.

### Resume

- Valid only when status is `paused`.
- Adds `now - pausedAt` to `pausedSeconds`.
- Sets status to `running` and clears `pausedAt`.
- Increments `revision`.

### End

- Valid only when an active session exists.
- Calculates active seconds from timestamps.
- Creates exactly one focus-history record through the existing `core.createFocusSession` path.
- Uses `completed: true` only for automatic pomodoro completion; manual end uses `completed: false`.
- Clears `activeFocus` only after history persistence succeeds.

### Automatic Completion

- The plugin checks derived remaining time on its one-second display tick.
- When remaining time reaches zero, it uses the same idempotent end path as a manual end.
- Repeated ticks or duplicate companion commands must not create duplicate history records.

## Plugin Lifecycle

- `DailyFlowPlugin.onload()` creates one `FocusTimerController` after loading normalized data.
- The controller restores `activeFocus` from plugin data.
- If a restored pomodoro has already reached zero, the plugin finalizes it once during startup.
- Views subscribe to controller changes and render the current snapshot.
- Closing or switching `DailyFlowView` only removes the view subscription; it does not stop the timer.
- `DailyFlowPlugin.onunload()` closes the companion connection and display interval without ending the session.

The plugin data schema must add:

```json
{
  "activeFocus": null,
  "settings": {
    "focusCompanionEnabled": true
  }
}
```

`focusCompanionEnabled` defaults to `true`. This setting controls automatic connection and on-demand launch. Launch at login remains an operating-system setting owned by the companion.

## Local Communication

### Transport

- The companion hosts a WebSocket server bound only to `127.0.0.1`.
- It uses a fixed documented port for the first version: `47321`.
- The plugin is the WebSocket client.
- No HTTP endpoint, LAN binding, cloud relay, or telemetry is added.

### Pairing

- On first launch, the companion generates a cryptographically random 32-byte token.
- The companion stores the token in its private application configuration directory.
- The plugin registers an Obsidian protocol handler named `dailyflow-companion-pair`.
- After the user selects Pair with DailyFlow, the companion opens `obsidian://dailyflow-companion-pair?token=<token>` so the plugin can store the token.
- The plugin stores the token in its own plugin data.
- Every WebSocket connection sends the token in the first `hello` message.
- The companion closes unauthenticated connections without sending focus state.

The token is local authentication, not account security. It prevents unrelated local web content from controlling the timer accidentally.

### Message Envelope

Every message uses:

```json
{
  "protocolVersion": 1,
  "type": "state",
  "requestId": "optional-command-id",
  "payload": {}
}
```

Supported plugin-to-companion messages:

- `hello`: plugin version, authentication token, and supported protocol version.
- `state`: complete current focus snapshot, including derived seconds and connection state.
- `request-settings`: asks for companion settings such as launch-at-login state.
- `set-autostart`: asks the companion to enable or disable launch at login.
- `show-widget`: asks Windows to show the card for the active session.
- `command-result`: accepted or rejected result for one command.

Supported companion-to-plugin messages:

- `hello`: companion version and supported protocol version, sent only after authentication succeeds.
- `request-state`: asks the plugin to resend the complete snapshot.
- `pause`: includes `sessionId` and expected `revision`.
- `resume`: includes `sessionId` and expected `revision`.
- `end`: includes `sessionId` and expected `revision`.
- `open-dailyflow`: asks the plugin to activate the DailyFlow focus page.
- `autostart-status`: reports whether launch at login is enabled.

Commands with an unknown type, invalid payload, stale `sessionId`, or stale `revision` are rejected. After rejection, the plugin sends the current full state so the companion recovers without guessing.

### Reconnection

- The plugin connects on load when `focusCompanionEnabled` is true.
- Reconnection delays are 1, 2, 5, 10, and then 30 seconds, capped at 30 seconds.
- Starting a focus session triggers an immediate connection attempt.
- If the port is unavailable, the plugin invokes `dailyflow-companion://show` once for that start action and retries.
- Connection failures do not show repeated notices. One actionable notice may say that the companion is not installed or could not be opened.

## Windows Experience

The Windows companion uses one frameless, non-resizable, always-on-top window approximately `320 x 112` logical pixels.

The card contains:

- A circular progress indicator.
- A pause or resume control inside the indicator.
- The task title, truncated to one line.
- A large `MM:SS` display.
- A small overflow menu for End focus, Open DailyFlow, Launch at login, and Quit companion.
- A close control that hides the card without ending the focus session.

Behavior:

- Starting or resuming a session shows the card unless the user manually hid it during that session.
- The window can be dragged from unused card space.
- Its last valid position is persisted.
- On startup, an off-screen saved position is clamped to the nearest visible monitor work area.
- It stays above ordinary application windows.
- It does not appear as a separate taskbar item.
- Ending the session hides the card and leaves the companion available in the Windows notification area.
- Quitting the companion does not end the DailyFlow session.

The card should match the supplied TickTick reference: white surface, restrained shadow, rounded corners, blue progress accent, compact hierarchy, and no decorative additions unrelated to the reference.

## macOS Experience

The macOS companion runs as a menu bar application without a normal Dock window.

During an active session, the menu bar title is:

```text
◯ 24:59
```

The production implementation must use a proper template image for the progress icon rather than a text-circle asset. The title uses monospaced digits to prevent width changes each second.

Clicking the menu bar item opens a native menu containing:

- Current task title or `自由专注`.
- Current status and formatted time.
- Pause or Resume.
- End focus.
- Open DailyFlow.
- Launch at login, shown as a checked setting.
- Quit DailyFlow Companion.

When idle, the menu bar shows the DailyFlow template icon without a time title. Ending a session returns it to idle state. Quitting the companion does not end the focus session.

## Launch at Login and On-Demand Launch

Launch at login defaults to off.

The user can change it from:

- The Windows overflow menu or notification-area menu.
- The macOS menu bar menu.
- A read-through control in DailyFlow settings when the companion is connected.

The companion is the authority for the operating-system autostart state. DailyFlow requests a change and displays the confirmed result; it does not assume the request succeeded.

Launch at login and on-demand launch are independent:

- When launch at login is on, the companion starts hidden with the operating system.
- When launch at login is off, starting a focus session may still invoke `dailyflow-companion://show`.
- Disabling `focusCompanionEnabled` in DailyFlow prevents connection and on-demand launch but does not alter the operating-system launch-at-login choice.

## Error Handling

### Companion Not Installed

DailyFlow focus continues normally. The plugin shows at most one notice for the user action, with instructions to install or enable the companion. It must not retry the custom URL repeatedly.

### Companion Disconnected

The Windows card or macOS menu shows `DailyFlow 未连接`. Timer controls are disabled. The last time value is not presented as live progress.

### Protocol Version Mismatch

Both sides show an update-required state and refuse timer commands. The plugin focus page continues working.

### Invalid or Stale Command

The plugin rejects the command, sends `command-result` with a stable error code, then sends the current state.

Stable error codes:

- `unauthorized`
- `unsupported_protocol`
- `invalid_message`
- `no_active_session`
- `session_mismatch`
- `revision_mismatch`
- `invalid_transition`
- `persistence_failed`

### Persistence Failure

The state transition is not announced as successful. The plugin retains the last persisted state, reports `persistence_failed`, and shows an Obsidian notice. Ending must not clear the session if its history record could not be saved.

## Settings

DailyFlow adds a desktop companion section with:

- `Enable desktop focus companion`, default on.
- Connection status: Connected, Not connected, Not installed, or Update required.
- `Launch at login`, enabled only while connected and reflecting companion-confirmed state.
- `Open companion` button.
- `Pair companion` button when no token is stored.

No companion settings appear on mobile. The plugin must retain `isDesktopOnly: false`; mobile continues to use the existing in-Obsidian focus page without attempting companion startup.

## Testing Strategy

### Plugin Unit Tests

Test the pure controller with fixed timestamps:

- Start pomodoro and stopwatch sessions.
- Pause and resume without counting paused time.
- Derive remaining and elapsed seconds.
- Restore persisted running and paused sessions.
- Automatically complete an expired pomodoro once.
- Reject invalid state transitions.
- Reject stale session IDs and revisions.
- Preserve active state when a view closes.
- Create one history entry on end.
- Retain active state when persistence fails.

### Bridge Tests

- Validate every message type and required field.
- Reject unauthenticated connections.
- Reject incompatible protocol versions.
- Verify reconnection delay selection.
- Verify one on-demand launch attempt per focus start.
- Verify full-state resend after stale commands.

### Companion Tests

- Reduce state messages into idle, running, paused, disconnected, and update-required views.
- Format pomodoro and stopwatch display values.
- Enable and disable controls by connection and session status.
- Verify autostart state is displayed only after native confirmation.

### Native Smoke Tests

Run on physical Windows and macOS environments:

- Windows window is always on top, draggable, hidden from taskbar, and position-safe across monitor changes.
- Windows notification-area menu remains available after the card is hidden.
- macOS menu bar title updates without excessive width changes.
- Launch-at-login can be enabled and disabled from the application.
- The custom URL protocol launches an installed, stopped companion.
- Quitting the companion leaves the Obsidian session intact.

### Existing Regression Checks

The implementation must continue to run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/*.test.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/build.mjs
```

The existing `src/focus-page.test.js` contract must remain intact and gain assertions for plugin-owned timer state without removing its accepted layout and accounting checks.

## Acceptance Criteria

- Starting focus in Obsidian displays the Windows card or macOS menu bar timer within two seconds when the companion is installed.
- Displayed time differs from the plugin-derived time by no more than one second.
- Pause, resume, and end from either surface update the other surface within one second.
- Closing or switching the DailyFlow view does not stop or reset focus.
- Reloading the plugin restores a persisted active session using timestamps.
- Automatic pomodoro completion and manual end each create exactly one history entry.
- The user can enable and disable launch at login, and the setting survives restart.
- With launch at login disabled, starting focus can still launch the installed companion on demand.
- Hiding or quitting the companion does not end focus.
- Disconnecting the companion does not break or reset the Obsidian focus page.
- Mobile does not attempt to connect to or launch the companion.
- No network listener is exposed beyond `127.0.0.1`.
- No sibling feature branch or `feature/release-polish` code is included in this feature work.

## Delivery Phases

1. **Platform spike:** prove Tauri always-on-top, menu bar title, autostart toggle, custom URL launch, and loopback WebSocket on real Windows and macOS systems.
2. **Plugin timer extraction:** introduce the plugin-owned, timestamp-based controller and persistence with no companion dependency.
3. **Authenticated bridge:** add pairing, protocol validation, reconnect behavior, and command handling.
4. **Windows experience:** build and verify the reference-aligned focus card and notification-area controls.
5. **macOS experience:** build and verify the menu bar timer and native menu controls.
6. **Settings and resilience:** expose companion status, optional autostart, disconnect behavior, and mobile guards.
7. **Packaging proof:** produce unsigned local test builds for Windows and macOS and document installation warnings.

Each phase must be independently testable and locally committed. No push, tag, GitHub Release, signing purchase, or public distribution is part of this plan without separate authorization.

## Deferred Decisions

The following are intentionally outside the first implementation and require a later design decision rather than an implicit implementation choice:

- Continuing focus after Obsidian exits.
- Companion-owned offline history queueing.
- Signed installers and macOS notarization.
- Automatic updates.
- Linux support.
- Break timers, notifications, and sounds.
- Multi-vault pairing.

For the first version, one companion pairs with one active DailyFlow vault. Pairing a different vault replaces the prior pairing after explicit confirmation.
