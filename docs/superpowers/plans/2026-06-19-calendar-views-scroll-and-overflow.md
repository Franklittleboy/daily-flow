# Calendar Views Scroll And Overflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make month overflow behave like TickTick `+x` with a full-day task list, and change month/week calendars into session-only continuous scrolling windows that snap to complete 5-week and 7-day ranges.

**Architecture:** Keep the existing calendar entry points in `src/obsidian-plugin.js`, but replace fixed month/week range rendering with viewport-and-track rendering backed by lightweight in-memory anchor state. Reuse the existing overlay card pattern for the month overflow full-day list so the change stays local to calendar UI.

**Tech Stack:** Plain JavaScript, Node test runner, existing DailyFlow DOM rendering helpers, existing CSS.

---

### Task 1: Lock the new calendar contract in tests

**Files:**
- Modify: `src/calendar-views.test.js`
- Reference: `src/obsidian-plugin.js`

- [ ] **Step 1: Write failing contract assertions for the new behaviors**

Add assertions that require:
- a clickable month overflow button class instead of passive `daily-flow-more`
- a day-list open method/state for month overflow
- week rendering to use a 7-day sliding range helper instead of `core.getWeekDays(...)`
- month rendering to use a 5-week sliding range helper instead of fixed `core.getMonthGrid(...)`
- session-only reset helpers for returning to today-based anchors

- [ ] **Step 2: Run the calendar contract test and verify it fails**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/calendar-views.test.js
```

Expected: FAIL because the new contract names/behaviors do not exist yet.

- [ ] **Step 3: Keep the rest of the accepted assertions intact**

Preserve the existing checks for:
- `core.formatLunarDay(cell.date)`
- `tasks.slice(0, 6)`
- `daily-flow-week-all-day`
- `daily-flow-week-resizer`
- `for (let hour = 0; hour < 24; hour += 1)`
- `timeScroll.scrollTop = 8 * 64`
- `.daily-flow-calendar-task.is-todo`
- `.daily-flow-week-time-scroll`

### Task 2: Implement month overflow full-day list behavior

**Files:**
- Modify: `src/obsidian-plugin.js`
- Modify: `styles.css`
- Test: `src/calendar-views.test.js`

- [ ] **Step 1: Add minimal in-memory state for an expanded month day list**

Add a calendar-only state field that stores the currently expanded month date, and clear it when:
- changing calendar mode
- moving between calendar ranges
- closing the overlay

- [ ] **Step 2: Replace passive `+n` overflow text with a clickable `+x` button**

In `renderMonth(...)`:
- keep `tasks.slice(0, 6)`
- render a button-like overflow control when `tasks.length > 6`
- stop propagation so it does not trigger blank-cell creation
- open the full-day list state for that date

- [ ] **Step 3: Render a compact full-day list overlay using the existing detail-layer pattern**

Add a renderer that:
- shows the selected date as the title
- lists all tasks for that date
- reuses task status styling
- opens existing task detail when an item is clicked
- closes on outside click

- [ ] **Step 4: Add CSS for TickTick-like `+x` and day-list card styling**

Style goals:
- `+x` looks like a compact overflow chip rather than body text
- full-day list card feels aligned with the supplied reference
- no change to unrelated detail card styles

- [ ] **Step 5: Run the calendar contract test and make it pass for overflow behavior**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/calendar-views.test.js
```

Expected: overflow-related assertions pass, with any remaining failures only coming from the not-yet-implemented sliding window behavior.

### Task 3: Implement 7-day continuous week browsing with snap-to-day

**Files:**
- Modify: `src/obsidian-plugin.js`
- Modify: `styles.css`
- Test: `src/calendar-views.test.js`

- [ ] **Step 1: Add week-range helpers for arbitrary consecutive 7-day windows**

Introduce a helper that returns seven consecutive dates from a supplied anchor date without aligning to configured week start.

- [ ] **Step 2: Replace fixed week rendering with a horizontally scrollable viewport and inner track**

Update week rendering so:
- the header, all-day row, and time grid share the same consecutive day list
- the viewport can scroll horizontally
- the initial render positions the viewport around today
- state is not persisted outside the active rendered session

- [ ] **Step 3: Add snap-on-settle behavior**

Use a lightweight scroll-end timer to:
- measure day-column width
- compute nearest day boundary
- scroll smoothly to that boundary
- keep exactly seven full columns visible after snapping

- [ ] **Step 4: Update CSS for the horizontal viewport/track layout**

Ensure:
- no regression to the all-day resizer
- no regression to the 8:00 time-grid default vertical scroll
- header and body stay aligned during horizontal motion

- [ ] **Step 5: Re-run the calendar contract test**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/calendar-views.test.js
```

Expected: week sliding-window assertions pass.

### Task 4: Implement 5-week continuous month browsing with snap-to-week

**Files:**
- Modify: `src/obsidian-plugin.js`
- Modify: `styles.css`
- Test: `src/calendar-views.test.js`

- [ ] **Step 1: Add month-range helpers for a consecutive 5-week viewport**

Introduce helpers that:
- build enough consecutive weeks around today for scrolling room
- render 5 full visible week rows at a time
- do not rely on the current fixed single-month `core.getMonthGrid(...)` output for the visible range

- [ ] **Step 2: Replace fixed month grid rendering with a vertically scrollable viewport and inner track**

Update month rendering so:
- weekday headers stay at the top
- the day grid becomes a vertically scrollable stack of week rows
- each row still contains 7 dates
- initial render positions the viewport around today

- [ ] **Step 3: Add snap-on-settle behavior for weeks**

Use measured row height to:
- detect the nearest week boundary
- smoothly settle there
- leave exactly five full week rows visible

- [ ] **Step 4: Re-run the calendar contract test and fix remaining failures**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/calendar-views.test.js
```

Expected: PASS.

### Task 5: Run full calendar-view verification

**Files:**
- Verify: `src/calendar-views.test.js`
- Verify: `src/obsidian-plugin.js`
- Verify: `styles.css`

- [ ] **Step 1: Run the feature contract test**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/calendar-views.test.js
```

Expected: PASS.

- [ ] **Step 2: Run the full test suite**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --test src/*.test.js
```

Expected: PASS.

- [ ] **Step 3: Run syntax verification**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node --check src/obsidian-plugin.js
```

Expected: exit 0.

- [ ] **Step 4: Run the build**

Run:

```bash
/Users/frank/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin/node scripts/build.mjs
```

Expected: exit 0 and generated build artifacts.
