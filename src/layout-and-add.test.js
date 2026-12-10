const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const path = require("node:path");
const test = require("node:test");

test("DailyFlow uses a compact right navigation rail beside the main content", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.doesNotMatch(source, /renderRail\(\)/);
  assert.match(styles, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+56px/);
  assert.match(styles, /\.daily-flow-main\s*{[^}]*grid-column:\s*1/s);
  assert.doesNotMatch(styles, /\.daily-flow-rail\s*{/);
  assert.match(styles, /\.daily-flow-middle\s*{[^}]*grid-column:\s*2/s);
  assert.match(source, /const navItems = \[\s*\["tasks", "任务", "check-square"\],\s*\["calendar", "日历", "calendar-days"\],\s*\["focus", "专注", "target"\]\s*\]/s);
  assert.match(source, /createTickTickIcon\(icon\)/);
  assert.match(source, /item\.setAttribute\("title", label\)/);
  assert.match(styles, /\.daily-flow-middle-title\s*{[^}]*display:\s*none/s);
  assert.match(styles, /\.daily-flow-nav-label\s*{[^}]*display:\s*none/s);
  assert.match(styles, /\.daily-flow-nav-item\s*{[^}]*width:\s*42px/s);
});

test("task pages add a TickTick-like list column with a persisted draggable split", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /renderTaskSidebar\(\)/);
  assert.match(source, /daily-flow-task-sidebar/);
  assert.match(source, /saveTaskNavPaneWidth/);
  assert.match(source, /taskNavPaneWidth/);
  assert.match(source, /const navResizer = createEl\("div", "daily-flow-task-nav-resizer"\)/);
  assert.match(source, /this\.taskFilter = filter/);
  assert.match(styles, /\.daily-flow-task-board\s*{[^}]*grid-template-columns:\s*clamp\(128px,[^;]*var\(--daily-flow-task-nav-width\)[^;]*35%\)\s+6px\s+clamp\(190px,[^;]*var\(--daily-flow-task-list-width\)[^;]*52%\)\s+6px\s+minmax\(0,\s*1fr\)/s);
  assert.match(styles, /\.daily-flow-task-sidebar\s*{[^}]*padding:\s*22px 14px/s);
  assert.match(styles, /\.daily-flow-task-nav-resizer\s*{[^}]*cursor:\s*col-resize/s);
  assert.match(styles, /\.daily-flow-main\.is-focus\s*{[^}]*padding:\s*0/s);
  assert.doesNotMatch(source, /renderCalendar\(main\)[\s\S]{0,200}renderTaskSidebar/);
});

test("task lists offer inline quick entry alongside the detailed composer", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");

  assert.match(source, /daily-flow-quick-add/);
  assert.match(source, /renderHeader\(label,\s*\(\) => this\.openTaskModal/);
  assert.match(source, /daily-flow-day-add/);
  assert.match(source, /daily-flow-week-time-cell/);
});

test("month view renders readable task buttons inside date cells", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /daily-flow-day-top/);
  assert.match(source, /daily-flow-date-line/);
  assert.match(source, /daily-flow-lunar/);
  assert.match(source, /core\.formatLunarDay\(cell\.date\)/);
  assert.match(source, /createEl\("button", "daily-flow-calendar-task"/);
  assert.match(source, /daily-flow-day-overflow-row/);
  assert.match(source, /getVisibleMonthTaskCount\(/);
  assert.match(source, /this\.openTaskDetail\(task\)/);
  assert.match(source, /event\.stopPropagation\(\)/);
  assert.match(styles, /\.daily-flow-day-cell\s*{[^}]*gap:\s*2px/s);
  assert.match(styles, /\.daily-flow-month-weekdays\s*{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(92px,\s*1fr\)\)/s);
  assert.match(styles, /\.daily-flow-month-viewport\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-day-overflow-row\s*{[^}]*display:\s*grid/s);
  assert.match(styles, /\.daily-flow-day-overflow-row\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+auto/s);
  assert.match(styles, /\.daily-flow-weekday\s*{[^}]*min-height:\s*20px/s);
  assert.match(styles, /\.daily-flow-weekday\s*{[^}]*height:\s*20px/s);
  assert.match(styles, /\.daily-flow-weekday\s*{[^}]*padding:\s*3px 6px/s);
  assert.match(styles, /\.daily-flow-lunar\s*{[^}]*color:\s*var\(--text-faint\)/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*height:\s*16px/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*min-height:\s*0/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*padding:\s*0 6px/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*line-height:\s*14px/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*font-weight:\s*600/s);
  assert.match(styles, /\.daily-flow-calendar-task\s*{[^}]*justify-content:\s*flex-start/s);
});

test("calendar layout gives more width and height to the calendar grid", () => {
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(styles, /\.daily-flow-main\s*{[^}]*padding:\s*14px 18px/s);
  assert.match(styles, /\.daily-flow-main\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.daily-flow-main\s*{[^}]*flex-direction:\s*column/s);
  assert.match(styles, /\.daily-flow-main\.is-calendar \.daily-flow-header\s*{[^}]*margin-bottom:\s*10px/s);
  assert.match(styles, /\.daily-flow-month-shell\s*{[^}]*flex:\s*1 1 auto/s);
  assert.match(styles, /\.daily-flow-month-grid\s*{[^}]*min-height:\s*0/s);
  assert.match(styles, /\.daily-flow-month-grid\s*{[^}]*grid-auto-rows:\s*var\(--daily-flow-month-row-height/s);
});

test("calendar task detail popover supports completion and date picking", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /openTaskDetail\(task\)/);
  assert.match(source, /renderTaskDetail\(main,\s*"popover"\)/);
  assert.match(source, /daily-flow-detail-check/);
  assert.match(source, /core\.completeTask\(this\.plugin\.data,\s*task\.id,\s*checkbox\.checked\)/);
  assert.match(source, /daily-flow-detail-date-picker/);
  assert.match(source, /renderDetailDatePicker\(task\)/);
  assert.match(source, /core\.updateTask\(this\.plugin\.data,\s*task\.id,\s*\{\s*dueDate:/s);
  assert.match(styles, /\.daily-flow-detail-card\s*{[^}]*box-shadow:\s*0 18px 48px/s);
  assert.match(styles, /\.daily-flow-date-picker-grid\s*{[^}]*grid-template-columns:\s*repeat\(7,\s*1fr\)/s);
});

test("task popovers expose TickTick-like attachments, focus, and free markdown notes", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /activeTaskComposer/);
  assert.match(source, /renderTaskComposer\(main\)/);
  assert.match(source, /openTaskModal\(task\)[\s\S]*if \(!task\.id\)[\s\S]*activeTaskComposer/);
  assert.match(source, /daily-flow-modal-card/);
  assert.match(source, /daily-flow-modal-checklist-toggle/);
  assert.match(source, /renderComposerChecklist\(draft.subtasks/);
  assert.match(source, /field.placeholder = "添加检查事项"/);
  assert.match(source, /daily-flow-detail-menu/);
  assert.match(source, /添加子任务/);
  assert.match(source, /上传附件/);
  assert.match(source, /开始专注/);
  assert.match(source, /startFocusForTask\(task\.id\)/);
  assert.match(source, /renderTaskMarkdownBody\(task\)/);
  assert.match(source, /new EditorView\(/);
  assert.match(source, /EditorState\.create\(/);
  assert.match(source, /markdown\(\)/);
  assert.match(source, /dailyFlowMarkdownPreview\(\)/);
  assert.match(source, /TodoCheckboxWidget/);
  assert.match(source, /BulletWidget/);
  assert.match(source, /DividerWidget/);
  assert.match(source, /renderCodeMirrorSlashMenu\(wrapper,\s*view/);
  assert.match(source, /getCodeMirrorSlashTrigger\(view\)/);
  assert.match(source, /getEditorSlashCommands\(commands\)/);
  assert.match(source, /parseSlashCommandsInput/);
  assert.match(source, /Slash commands/);
  assert.match(styles, /\.daily-flow-detail-layer\s*{[^}]*align-items:\s*flex-end/s);
  assert.match(styles, /\.daily-flow-detail-layer\s*{[^}]*justify-content:\s*flex-start/s);
  assert.match(styles, /\.daily-flow-modal-card\s*{[^}]*width:\s*min\(400px,\s*calc\(100% - 16px\)\)/s);
  assert.match(styles, /\.daily-flow-modal-card\s*{[^}]*height:\s*min\(300px, 100%\)/s);
  assert.match(styles, /\.daily-flow-detail-card\s*{[^}]*width:\s*min\(520px,\s*calc\(100% - 48px\)\)/s);
  assert.match(styles, /\.daily-flow-detail-card\s*{[^}]*min-height:\s*360px/s);
  assert.match(styles, /\.daily-flow-root \.daily-flow-detail-title\s*{[^}]*font-size:\s*22px !important/s);
  assert.match(styles, /\.daily-flow-root \.daily-flow-detail-date\s*{[^}]*font-size:\s*15px !important/s);
  assert.match(styles, /\.daily-flow-detail-menu\s*{[^}]*box-shadow:\s*0 18px 44px/s);
  assert.match(styles, /\.daily-flow-detail-menu\s*{[^}]*right:\s*34px/s);
  assert.match(styles, /\.daily-flow-detail-menu\s*{[^}]*bottom:\s*90px/s);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-content\s*{[^}]*font-size:\s*16px/s);
  assert.match(styles, /\.daily-flow-detail-md-body \.cm-content\s*{[^}]*font-weight:\s*400/s);
  assert.match(styles, /\.daily-flow-cm-todo\s*{[^}]*display:\s*inline-grid/s);
  assert.match(styles, /\.daily-flow-cm-bullet\s*{[^}]*border-radius:\s*50%/s);
  assert.match(styles, /\.daily-flow-cm-divider\s*{[^}]*border-top:\s*1px solid var\(--daily-flow-line\)/s);
  assert.match(styles, /\.daily-flow-cm-strike\s*{[^}]*text-decoration:\s*line-through/s);
  assert.match(styles, /\.daily-flow-slash-menu\s*{[^}]*position:\s*absolute/s);
});

test("task detail views show image attachment previews instead of only file names", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /readAttachmentFile\(file\)/);
  assert.match(source, /dataUrl/);
  assert.match(source, /renderAttachments\(task\.attachments,\s*\(attachment\) => this\.openImagePreview\(attachment\)\)/);
  assert.match(source, /renderAttachments\(this\.task\.attachments/);
  assert.match(source, /isImageAttachment\(attachment\)/);
  assert.match(source, /createEl\("img", "daily-flow-attachment-image"/);
  assert.match(source, /openImagePreview\(attachment\)/);
  assert.match(source, /renderImagePreview\(main\)/);
  assert.match(source, /imagePreviewScale/);
  assert.match(source, /imagePreviewOffset/);
  assert.match(source, /bindImagePreviewPan\(stage\)/);
  assert.match(source, /setImagePreviewOffset/);
  assert.match(source, /daily-flow-attachment-more/);
  assert.match(source, /getAttachmentSource\(attachment\)/);
  assert.match(styles, /\.daily-flow-attachments\s*{[^}]*flex-direction:\s*column/s);
  assert.match(styles, /\.daily-flow-attachment-preview\s*{[^}]*position:\s*relative/s);
  assert.match(styles, /\.daily-flow-attachment-image\s*{[^}]*width:\s*100%/s);
  assert.match(styles, /\.daily-flow-attachment-image\s*{[^}]*object-fit:\s*cover/s);
  assert.match(styles, /\.daily-flow-attachment-more\s*{[^}]*position:\s*absolute/s);
  assert.match(styles, /\.daily-flow-image-preview-layer\s*{[^}]*position:\s*absolute/s);
  assert.match(styles, /\.daily-flow-image-preview-stage\s*{[^}]*cursor:\s*grab/s);
  assert.match(styles, /\.daily-flow-image-preview-image\s*{[^}]*transform:\s*translate\(var\(--daily-flow-image-x\),\s*var\(--daily-flow-image-y\)\)\s+scale\(var\(--daily-flow-image-scale\)\)/s);
});

test("task detail content matches TickTick-like side panel and calendar popover layout", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /const board = createEl\("div", "daily-flow-task-board"\)/);
  assert.match(source, /const list = createEl\("div", "daily-flow-task-list-pane"\)/);
  assert.match(source, /const detailResizer = createEl\("div", "daily-flow-task-resizer"\)/);
  assert.match(source, /saveTaskListPaneWidth/);
  assert.match(source, /taskListPaneWidth/);
  assert.match(source, /this\.renderTaskDetail\(board,\s*"panel"\)/);
  assert.match(source, /this\.renderTaskDetail\(main,\s*"popover"\)/);
  assert.match(source, /body\.addEventListener\("click", \(\) => this\.openTaskDetail\(task\)\)/);
  assert.match(source, /card\.addClass\(`is-\$\{presentation\}`\)/);
  assert.match(source, /daily-flow-detail-title-row/);
  assert.doesNotMatch(source, /daily-flow-detail-menu-button/);
  assert.doesNotMatch(source, /toggleTaskKind\(task\)/);
  assert.doesNotMatch(source, /getTaskKindToggleChanges\(task\)/);
  assert.doesNotMatch(source, /转换为待办|转换为笔记/);
  assert.match(source, /daily-flow-detail-content/);
  assert.match(source, /renderTaskMarkdownBody\(task\)/);
  assert.match(source, /getTaskMarkdownText\(task\)/);
  assert.match(source, /`- \[\$\{subtask\.completed \? "x" : " "\}\] \$\{subtask\.title\}`/);
  assert.doesNotMatch(source, /renderSubtasks\(task,\s*this\.detailSubtasksOpen\)/);
  assert.match(source, /if \(this\.detailDatePickerOpen\) \{\s*card\.appendChild\(this\.renderDetailDatePicker\(task\)\);\s*\}\s*const titleRow = createEl\("div", "daily-flow-detail-title-row"\)/s);
  assert.match(source, /card\.appendChild\(titleRow\);\s*const content = createEl\("div", "daily-flow-detail-content"\)/s);
  assert.match(source, /date\.addClass\("is-overdue"\)/);
  assert.match(styles, /\.daily-flow-task-board\s*{[^}]*grid-template-columns:\s*clamp\(128px,[^;]*var\(--daily-flow-task-nav-width\)[^;]*35%\)\s+6px\s+clamp\(190px,[^;]*var\(--daily-flow-task-list-width\)[^;]*52%\)\s+6px\s+minmax\(0,\s*1fr\)/s);
  assert.match(styles, /\.daily-flow-task-resizer\s*{[^}]*cursor:\s*col-resize/s);
  assert.match(styles, /\.daily-flow-task-list-pane\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.daily-flow-task-list-scroll\s*{[^}]*overflow-x:\s*hidden/s);
  assert.match(styles, /\.daily-flow-task-list-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-detail-card\.is-panel\s*{[^}]*border:\s*0/s);
  assert.match(styles, /\.daily-flow-detail-card\.is-panel\s*{[^}]*box-shadow:\s*none/s);
  assert.match(styles, /\.daily-flow-detail-card\.is-popover\s*{[^}]*border:\s*0/s);
  assert.match(styles, /\.daily-flow-detail-card\s*{[^}]*position:\s*relative/s);
  assert.match(styles, /\.daily-flow-detail-card\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.daily-flow-detail-header\s*{[^}]*grid-template-columns:\s*22px\s+minmax\(0,\s*1fr\)\s+28px/s);
  assert.match(styles, /\.daily-flow-detail-title-row\s*{[^}]*padding:\s*14px 20px 8px/s);
  assert.match(styles, /\.daily-flow-detail-content\s*{[^}]*padding:\s*0 20px 16px/s);
  assert.match(styles, /\.daily-flow-detail-title-row\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);
  assert.match(styles, /\.daily-flow-detail-title\s*{[^}]*border:\s*0 !important/s);
  assert.match(styles, /\.daily-flow-root \.daily-flow-detail-title\s*{[^}]*font-size:\s*22px !important/s);
  assert.match(styles, /\.daily-flow-detail-md-body\s*{[^}]*min-height:\s*min\(520px,\s*calc\(100vh - 260px\)\)/s);
  assert.match(styles, /\.daily-flow-detail-content\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-detail-md-body\s*{[^}]*overflow:\s*visible/s);
  assert.match(styles, /\.daily-flow-detail-title,\s*\.daily-flow-detail-md-body\s*{[^}]*box-shadow:\s*none !important/s);
  assert.match(styles, /\.daily-flow-detail-date\s*{[^}]*background:\s*transparent/s);
  assert.match(styles, /\.daily-flow-detail-date-picker\s*{[^}]*position:\s*absolute/s);
  assert.match(styles, /\.daily-flow-detail-date-picker\s*{[^}]*top:\s*58px/s);
  assert.match(styles, /\.daily-flow-detail-date-picker\s*{[^}]*left:\s*min\(20px, 4%\)/s);
  assert.match(styles, /\.daily-flow-detail-footer\s*{[^}]*margin-top:\s*auto/s);
  assert.match(styles, /\.daily-flow-detail-footer\s*{[^}]*border-top:\s*0/s);
  assert.match(styles, /\.daily-flow-detail-date\.is-overdue\s*{[^}]*color:\s*#ef4444/s);
});

test("task rows expose a minimal TickTick-like context menu with date shortcuts", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /row\.addEventListener\("contextmenu"/);
  assert.match(source, /openTaskContextMenu\(task,\s*event\)/);
  assert.match(source, /renderTaskContextMenu\(main\)/);
  assert.match(source, /positionTaskContextMenu\(menu\)/);
  assert.match(source, /menu\.getBoundingClientRect\(\)/);
  assert.match(source, /window\.innerHeight/);
  assert.match(source, /daily-flow-task-context-menu/);
  assert.match(source, /setTaskDueDate\(task,\s*core\.formatLocalDate\(new Date\(\)\)\)/);
  assert.match(source, /setTaskDueDate\(task,\s*core\.formatLocalDate\(core\.addDays\(new Date\(\),\s*1\)\)\)/);
  assert.match(source, /setTaskDueDate\(task,\s*core\.formatLocalDate\(core\.addDays\(new Date\(\),\s*7\)\)\)/);
  assert.match(source, /setTaskDueDate\(task,\s*null\)/);
  assert.match(source, /daily-flow-context-placeholder/);
  assert.match(source, /添加子任务/);
  assert.doesNotMatch(source, /转换为笔记/);
  assert.match(source, /删除/);
  assert.match(styles, /\.daily-flow-task-context-menu\s*{[^}]*box-shadow:\s*0 18px 44px/s);
  assert.match(styles, /\.daily-flow-context-date-row\s*{[^}]*grid-template-columns:\s*repeat\(5,\s*1fr\)/s);
  assert.match(styles, /\.daily-flow-context-placeholder\s*{[^}]*opacity:\s*0\.54/s);
});

test("calendar task bars use deeper todo color and lighter completed color", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /styleCalendarTask\(bar,\s*task\)/);
  assert.match(source, /styleCalendarTask\(taskButton,\s*task\)/);
  assert.match(source, /task\.completed\)[^}]*button\.addClass\("is-completed"\)/s);
  assert.match(styles, /--daily-flow-accent-bar:\s*#4f6ff2/);
  assert.match(styles, /\.daily-flow-calendar-task\.is-completed,\s*\.daily-flow-week-task\.is-completed\s*{[^}]*background:\s*#d7defc/s);
  assert.match(styles, /\.daily-flow-calendar-task\.is-completed,\s*\.daily-flow-week-task\.is-completed\s*{[^}]*color:\s*#7a8294/s);
});

test("week view task rows stay compact for dense daily schedules", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /daily-flow-week-head/);
  assert.match(source, /daily-flow-week-track/);
  assert.match(source, /daily-flow-week-panel/);
  assert.match(source, /daily-flow-week-all-day/);
  assert.match(source, /daily-flow-week-resizer/);
  assert.match(source, /daily-flow-week-time-scroll/);
  assert.match(source, /daily-flow-week-time-grid/);
  assert.match(source, /getSlidingWeekPanels\(/);
  assert.match(source, /core\.startOfWeek\(new Date\(\),\s*this\.plugin\.data\.settings\.weekStartsOn\)/);
  assert.match(source, /getVisibleWeekDays\(anchorDate\)/);
  assert.match(source, /for \(let hour = 0; hour < 24; hour \+= 1\)/);
  assert.doesNotMatch(source, /daily-flow-week-index/);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*height:\s*18px/s);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*min-height:\s*0/s);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*padding:\s*0 6px/s);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*line-height:\s*16px/s);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*justify-content:\s*flex-start/s);
  assert.match(styles, /\.daily-flow-week-task\s*{[^}]*margin-bottom:\s*3px/s);
  assert.match(styles, /\.daily-flow-week-viewport\s*{[^}]*overflow-x:\s*auto/s);
  assert.match(styles, /\.daily-flow-week-track\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.daily-flow-week-track\s*{[^}]*height:\s*100%/s);
  assert.match(styles, /\.daily-flow-week-panel\s*{[^}]*flex:\s*0 0 100%/s);
  assert.match(styles, /\.daily-flow-week-panel\s*{[^}]*min-height:\s*100%/s);
  assert.match(styles, /\.daily-flow-week-panel\s*{[^}]*height:\s*100%/s);
  assert.match(styles, /\.daily-flow-week\s*{[^}]*height:\s*100%/s);
  assert.match(styles, /\.daily-flow-week\s*{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.daily-flow-week-head\s*{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.daily-flow-week-all-day\s*{[^}]*grid-template-columns:\s*repeat\(7,\s*minmax\(0,\s*1fr\)\)/s);
  assert.match(styles, /\.daily-flow-week\s*{[^}]*grid-template-rows:\s*24px var\(--daily-flow-week-all-day-height,\s*minmax\(260px,\s*1fr\)\) 6px minmax\(300px,\s*1fr\)/s);
  assert.match(styles, /\.daily-flow-week\s*{[^}]*overflow:\s*hidden/s);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*grid-column:\s*1 \/ -1/s);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*height:\s*100%/s);
  assert.match(styles, /\.daily-flow-week-time-scroll\s*{[^}]*overflow-y:\s*auto/s);
  assert.match(styles, /\.daily-flow-week-time-grid\s*{[^}]*grid-auto-rows:\s*64px/s);
  assert.match(styles, /\.daily-flow-week-time-label\s*{[^}]*display:\s*flex/s);
});

test("month overflow popup stays anchored near the source day cell", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /day\.dataset\.date = cell\.date/);
  assert.match(source, /positionMonthDayListCard\(/);
  assert.match(source, /querySelector\(`\.daily-flow-day-cell\[data-date="\$\{this\.activeMonthDayListDate\}"\]`\)/);
  assert.match(styles, /\.daily-flow-month-day-list-layer\s*{[^}]*position:\s*absolute/s);
  assert.match(styles, /\.daily-flow-month-day-list-card\s*{[^}]*position:\s*absolute/s);
  assert.match(styles, /\.daily-flow-month-day-list-card\s*{[^}]*width:\s*min\(360px,\s*calc\(100% - 24px\)\)/s);
});

test("task list rows use a single readable line with right-side date", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /daily-flow-task-date/);
  assert.doesNotMatch(source, /daily-flow-task-meta/);
  assert.doesNotMatch(source, /renderAddTaskRow\(this\.defaultDueDateForFilter\(\)\)/);
  assert.match(source, /daily-flow-quick-add/);
  assert.match(styles, /grid-template-columns:\s*24px\s+minmax\(0,\s*1fr\)\s+minmax\(74px,\s*auto\)\s+28px/);
  assert.match(styles, /\.daily-flow-check\s*{[^}]*justify-self:\s*center/s);
  assert.match(styles, /\.daily-flow-check\s*{[^}]*align-self:\s*center/s);
  assert.match(styles, /\.daily-flow-task-body\s*{[^}]*display:\s*flex/s);
  assert.match(styles, /\.daily-flow-task-body\s*{[^}]*align-items:\s*flex-start/s);
  assert.match(styles, /\.daily-flow-task-body\s*{[^}]*padding:\s*0/s);
  assert.match(styles, /\.daily-flow-task-title\s*{[^}]*white-space:\s*normal/s);
  assert.match(styles, /\.daily-flow-task-date\s*{[^}]*justify-self:\s*end/s);
});

test("visual chrome stays light and TickTick-like", () => {
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(styles, /--daily-flow-line:\s*rgba\(142,\s*149,\s*166,\s*0\.16\)/);
  assert.match(styles, /\.daily-flow-root button\s*{[^}]*box-shadow:\s*none/s);
  assert.match(styles, /\.daily-flow-root button\s*{[^}]*appearance:\s*none/s);
  assert.match(styles, /\.daily-flow-middle\s*{[^}]*border-left:\s*1px solid var\(--daily-flow-line\)/s);
  assert.match(styles, /\.daily-flow-task-row\s*{[^}]*border-bottom:\s*1px solid var\(--daily-flow-line\)/s);
  assert.match(styles, /\.daily-flow-week-column\s*{[^}]*border:\s*0/s);
});

test("focus view follows TickTick-like pomodoro layout", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /renderFocusHeader\(\)/);
  assert.match(source, /番茄专注/);
  assert.match(source, /番茄计时/);
  assert.match(source, /正计时/);
  assert.match(source, /daily-flow-focus-overview/);
  assert.match(source, /专注记录/);
  assert.match(styles, /\.daily-flow-focus-layout\s*{[^}]*grid-template-columns:\s*minmax\(0,\s*0\.97fr\)\s+minmax\(0,\s*1\.03fr\)/s);
  assert.match(styles, /\.daily-flow-focus-ring\s*{[^}]*width:\s*min\(250px,\s*90%\)/s);
  assert.match(styles, /\.daily-flow-focus-start\s*{[^}]*background:\s*var\(--daily-flow-accent\)/s);
});

test("focus view exposes task binding and saves only active focus time", () => {
  const source = readFileSync(path.resolve(__dirname, "obsidian-plugin.js"), "utf8");
  const styles = readFileSync(path.resolve(__dirname, "../styles.css"), "utf8");

  assert.match(source, /daily-flow-focus-task-binding/);
  assert.match(source, /自由专注/);
  assert.match(source, /taskPicker\.addEventListener\("change"[\s\S]*this\.render\(\)/);
  assert.match(source, /this\.plugin\.focusTimer\.pause\(\)/);
  assert.match(source, /this\.plugin\.focusTimer\.resume\(\)/);
  assert.match(source, /this\.plugin\.focusTimer\.end\(completed\)/);
  assert.match(styles, /\.daily-flow-focus-task-binding\s*{/);
  assert.doesNotMatch(styles, /\.daily-flow-focus-select\s*{[^}]*pointer-events:\s*none/s);
});
