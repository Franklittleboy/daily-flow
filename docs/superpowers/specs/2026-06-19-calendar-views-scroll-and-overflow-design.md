# Calendar Views Scroll And Overflow Design

**Scope**

This design only covers the `feature/calendar-views` worktree and only changes month-view and week-view behavior.

**Goal**

Make the month view behave more like TickTick when a day cell overflows, and make both calendar views browsable as continuous sliding windows that snap back to a complete visible range after scrolling stops.

## Confirmed Requirements

- Month view keeps the current per-cell task capacity limit.
- When a month cell has more tasks than can be shown, the overflow affordance becomes a TickTick-like `+x` indicator.
- Clicking `+x` opens the full task list for that day instead of creating a new task.
- Clicking blank space in a day cell should still create a task for that day.
- Week view becomes horizontally scrollable and always settles on an arbitrary continuous 7-day window after scroll end.
- Month view becomes vertically scrollable and always settles on an arbitrary continuous 5-week window after scroll end.
- While scrolling, the viewport may temporarily stop between exact day or week boundaries for visual smoothness.
- After scrolling ends, the UI snaps to the nearest valid boundary.
- Scroll position is session-only. Leaving the plugin, leaving Obsidian, or switching away from the view resets the calendar back to the current today-based position.
- Do not change unrelated areas, do not merge sibling feature branches, and do not persist preview-only state.

## Current Baseline

The current calendar implementation has these relevant behaviors:

- Month view renders a fixed month grid from `core.getMonthGrid(...)`.
- Month overflow is currently a plain text `+n` element and is not clickable.
- Clicking a month cell opens task creation for that date.
- Week view renders exactly one natural week from `core.getWeekDays(...)`.
- Week time grid scroll already resets to `8 * 64` pixels on render.
- Calendar detail UI already has an overlay card system that can be reused for a day task list instead of building a new modal stack.

## Proposed Interaction Model

### 1. Month overflow behavior

- Keep rendering the first six visible task bars exactly as today.
- Replace the current passive overflow text with a small button-like `+x` element styled close to the TickTick reference.
- Clicking a visible task still opens that task’s detail card.
- Clicking `+x` opens a day summary popover anchored inside the calendar area.
- The day summary popover shows the full task list for that date in order, using the existing calendar task color language.
- The day summary popover is for viewing and opening tasks, not for inline task creation.
- Clicking blank cell space still opens task creation for that date.

### 2. Week view continuous browsing

- Replace the fixed natural-week render with a 7-column viewport over a larger horizontally scrollable strip of consecutive days.
- The visible window can begin on any date, not just the configured week start.
- Header row, all-day row, and time-grid columns must stay visually aligned and move together.
- Scrolling can stop at arbitrary pixel positions during gesture/momentum.
- Once scrolling settles, the viewport snaps to the nearest full-day boundary.
- After snapping, exactly 7 complete day columns are visible.
- Re-entering week view recomputes from today instead of restoring the prior scrolled position.

### 3. Month view continuous browsing

- Replace the fixed natural-month grid with a 5-week viewport over a larger vertically scrollable strip of consecutive weeks.
- Each visible row still shows 7 consecutive dates.
- The viewport can begin on any week boundary, not just the first week of a named month.
- Scrolling can pause between week boundaries during gesture/momentum.
- Once scrolling settles, the viewport snaps to the nearest full-week boundary.
- After snapping, exactly 5 complete week rows are visible.
- Re-entering month view recomputes from today instead of restoring the prior scrolled position.

## State Model

Add lightweight in-memory state only:

- A derived `today`-based starting anchor for week mode.
- A derived `today`-based starting anchor for month mode.
- Ephemeral scroll containers and snap timers.
- Ephemeral day-list overlay state for the currently expanded month cell date.

Do not write any of this to plugin settings or persisted plugin data.

## Recommended Implementation Shape

### Calendar rendering

- Keep the existing `renderCalendar(main)` entry point.
- Extend the renderer so month and week modes can build a viewport wrapper plus an inner track.
- Generate a larger date range around today for each mode so scrolling has room in both directions without immediately rebuilding on every small move.
- Use simple DOM math for snapping:
  - week mode snaps by day-column width
  - month mode snaps by week-row height

### Overflow day list

- Reuse the existing overlay/card presentation pattern instead of creating a separate modal system.
- Add a compact “day task list” card with:
  - date title
  - full list of tasks for that date
  - click-through to existing task detail
- Closing the card returns to the calendar without mutating task data.

## Error Handling And Edge Cases

- If a date has zero tasks, `+x` never appears.
- If a date has exactly six tasks, `+x` never appears.
- If snapping math cannot measure the container yet, skip one frame and retry instead of forcing a bad position.
- If the user changes mode while a day list is open, close the day list.
- If the currently open day list date scrolls out of view, the overlay may stay open until dismissed; it should not reopen itself automatically on rerender.

## Testing Strategy

Add or update contract coverage for:

- Month overflow renders `+x` instead of opening task creation.
- Clicking `+x` opens the full list for that day.
- Clicking month cell blank space still opens task creation.
- Week mode computes an arbitrary continuous 7-day range instead of a natural week helper result.
- Month mode computes an arbitrary continuous 5-week range instead of a fixed month-only grid.
- Scroll state is not persisted across re-entry; initial anchors return to the today-based default.
- Existing accepted behaviors remain intact:
  - lunar labels
  - max six visible month tasks
  - week all-day area
  - week resizer
  - default time scroll to 8:00

## Files Likely To Change

- `src/obsidian-plugin.js`
  - calendar rendering
  - scroll/snap state
  - month overflow interaction
  - day list overlay
- `styles.css`
  - TickTick-like `+x`
  - scroll viewport/track layout
  - snapped month/week presentation
  - day list overlay styling
- `src/calendar-views.test.js`
  - updated contract coverage for overflow and continuous-range rendering

## Out Of Scope

- Changing how many tasks fit inside a month cell
- Persisting scroll positions
- Reworking task detail editing behavior
- Adding drag-and-drop scheduling
- Changing non-calendar views
