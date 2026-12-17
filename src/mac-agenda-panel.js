// Runs in the sandboxed Mac panel. All vault text is rendered through textContent.
function mountAgendaPanel(el, send) {
  const filters = { inbox: "收集箱", today: "今天", next7: "最近 7 天" };
  let data;
  let selectedDate;
  let filter = "inbox";
  let sort = "due";
  let calendarAdding = false;
  const timeFormat = new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
  const toDay = date => Date.parse(date) / 86400000;
  const dayLabel = date => `${Number(date.slice(5, 7))}月${Number(date.slice(8))}日`;
  const node = (tag, label, className) => {
    const element = document.createElement(tag);
    if (label) element.textContent = label;
    if (className) element.className = className;
    return element;
  };

  function taskRow(task) {
    const row = node("div", "", task.completed ? "agenda-row done" : "agenda-row");
    const checkbox = node("button", task.completed ? "✓" : "", "agenda-check");
    checkbox.type = "button";
    checkbox.setAttribute("role", "checkbox");
    checkbox.setAttribute("aria-checked", String(task.completed));
    checkbox.setAttribute("aria-label", `${task.completed ? "恢复" : "完成"} ${task.title}`);
    checkbox.onclick = () => send("completeTask", { taskId: task.id, completed: !task.completed });
    const title = node("button", task.title, "agenda-title");
    title.type = "button";
    title.onclick = () => send("openMain", { taskId: task.id });
    row.append(checkbox, title);
    if (task.dueDate) {
      const overdue = !task.completed && task.dueDate < data.today;
      const label = overdue ? `${toDay(data.today) - toDay(task.dueDate)} 天`
        : task.dueDate === data.today ? "今天" : dayLabel(task.dueDate);
      const date = node("span", label, overdue ? "late" : task.dueDate === data.today ? "agenda-today" : "muted");
      row.append(date);
    }
    return row;
  }

  function group(list, label, tasks) {
    if (!tasks.length) return;
    list.append(node("h3", label));
    for (const task of tasks) list.append(taskRow(task));
  }

  function renderInbox() {
    if (!data) return;
    const list = el("inbox-list");
    const tasks = data.tasks.slice().sort((a, b) => {
      if (sort === "title") return a.title.localeCompare(b.title, "zh-CN");
      if (sort === "created") return b.createdAt.localeCompare(a.createdAt);
      return (a.dueDate || "").localeCompare(b.dueDate || "") ||
        (a.listOrderAt || a.createdAt).localeCompare(b.listOrderAt || b.createdAt);
    });
    list.replaceChildren();
    const todo = tasks.filter(task => !task.completed);
    if (filter !== "next7") group(list, "已过期", todo.filter(task => task.dueDate && task.dueDate < data.today));
    group(list, "今天", todo.filter(task => task.dueDate === data.today));
    if (filter !== "today") {
      group(list, "未来", todo.filter(task => task.dueDate > data.today &&
        (filter !== "next7" || toDay(task.dueDate) - toDay(data.today) <= 7)));
    }
    if (filter === "inbox") {
      group(list, "无日期", todo.filter(task => !task.dueDate));
      if (data.showCompleted) group(list, "已完成", tasks.filter(task => task.completed));
    }
    if (!list.childElementCount) list.append(node("p", "暂无待办", "empty"));
    el("inbox-input").placeholder = `添加至「${filters[filter]}」`;
  }

  function renderDay() {
    const list = el("calendar-list");
    list.replaceChildren();
    el("day-label").textContent = dayLabel(selectedDate);
    const tasks = data.tasks.filter(task => task.dueDate === selectedDate);
    for (const task of tasks.filter(task => !task.completed)) list.append(taskRow(task));
    const records = data.records.filter(record => record.date === selectedDate);
    if (records.length) list.append(node("h3", "专注记录"));
    for (const record of records) {
      const row = node("div", "", "agenda-row record");
      const range = `${timeFormat.format(new Date(record.startedAt))}–${timeFormat.format(new Date(record.endedAt))}`;
      row.append(node("span", "◷"), node("span", record.title, "record-title"), node("small", `${range} · ${record.minutes} 分钟`));
      list.append(row);
    }
    group(list, "已完成", tasks.filter(task => task.completed));
    if (!list.childElementCount) list.append(node("p", "这一天没有待办或专注记录", "empty"));
  }

  function renderCalendar() {
    if (!data) return;
    const { cells, label, weekStartsOn } = data.calendar;
    el("month-label").textContent = label;
    const grid = el("calendar-grid");
    grid.replaceChildren();
    const weekdays = weekStartsOn === "sunday" ? "日一二三四五六" : "一二三四五六日";
    for (const weekday of weekdays) grid.append(node("span", weekday, "weekday"));
    const activity = new Set([
      ...data.tasks.map(task => task.dueDate), ...data.records.map(record => record.date)
    ]);
    for (const cell of cells) {
      const button = node("button", "", "calendar-day");
      button.type = "button";
      button.classList.toggle("muted", !cell.inMonth);
      button.classList.toggle("has-activity", activity.has(cell.date));
      if (cell.mark) button.dataset.holiday = cell.mark;
      if (cell.festival) button.classList.add("festival");
      button.setAttribute("aria-label", [cell.date, cell.mark, cell.festival].filter(Boolean).join(" "));
      button.setAttribute("aria-pressed", String(cell.date === selectedDate));
      if (cell.date === data.today) button.setAttribute("aria-current", "date");
      button.append(node("span", String(Number(cell.date.slice(8)))), node("small", cell.lunar));
      button.onclick = () => {
        selectedDate = cell.date;
        for (const day of grid.querySelectorAll("button[aria-pressed=true]")) day.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-pressed", "true");
        renderDay();
      };
      grid.append(button);
    }
    renderDay();
  }

  function toggleCalendarAdd(show) {
    calendarAdding = show;
    el("calendar-form").hidden = !show;
    el("calendar-add").setAttribute("aria-expanded", String(show));
    if (show) el("calendar-input").focus();
  }

  for (const [id, date] of [["inbox", () => filter === "inbox" ? null : data.today], ["calendar", () => selectedDate]]) {
    el(id + "-form").onsubmit = event => {
      event.preventDefault();
      const title = el(id + "-input").value.trim();
      if (title) send("addTask", { title, dueDate: date(), form: id });
    };
  }
  el("inbox-filter").onchange = () => { filter = el("inbox-filter").value; renderInbox(); };
  el("inbox-sort").onchange = () => { sort = el("inbox-sort").value; renderInbox(); };
  el("calendar-add").onclick = () => toggleCalendarAdd(!calendarAdding);
  el("month-previous").onclick = () => send("month", { step: -1 });
  el("month-next").onclick = () => send("month", { step: 1 });
  el("month-today").onclick = () => {
    if (send("month", { step: 0 })) {
      selectedDate = data.today;
      renderCalendar();
    }
  };

  return {
    paint(next) {
      const monthChanged = next.calendar.label !== data?.calendar.label;
      data = next;
      if (!selectedDate) selectedDate = next.today;
      if (monthChanged && !next.calendar.cells.some(cell => cell.date === selectedDate && cell.inMonth)) {
        selectedDate = next.calendar.cells.find(cell => cell.inMonth).date;
      }
      renderInbox();
      renderCalendar();
    },
    saved(kind, title, form) {
      if (kind !== "addTask") return;
      const input = el(form + "-input");
      if (input?.value.trim() === title) input.value = "";
    }
  };
}

const agendaHtml = `
<section id="inbox-page" class="agenda" hidden>
  <header>
    <select id="inbox-filter" aria-label="任务范围"><option value="inbox">收集箱</option><option value="today">今天</option><option value="next7">最近 7 天</option></select>
    <label class="sort-label"><span aria-hidden="true">⇅</span><select id="inbox-sort" aria-label="任务排序"><option value="due">按日期排序</option><option value="created">最近创建</option><option value="title">按标题排序</option></select></label>
  </header>
  <form id="inbox-form" class="agenda-form"><input id="inbox-input" aria-label="待办标题" autocomplete="off" maxlength="1000"><button aria-label="添加待办" title="添加待办">+</button></form>
  <div class="agenda-scroll" id="inbox-list"></div>
</section>
<section id="calendar-page" class="agenda" hidden>
  <header>
    <strong id="month-label"></strong>
    <div class="calendar-tools">
      <button id="calendar-add" aria-label="新增选中日期的待办" aria-expanded="false" title="添加待办">+</button>
      <button id="month-previous" aria-label="上个月" title="上个月">‹</button>
      <button id="month-today" aria-label="回到今天" title="回到今天">·</button>
      <button id="month-next" aria-label="下个月" title="下个月">›</button>
    </div>
  </header>
  <div class="agenda-scroll calendar-scroll">
    <div id="calendar-grid" aria-label="月历"></div>
    <div class="agenda-day">
      <h3 id="day-label"></h3>
      <form id="calendar-form" class="agenda-form" hidden><input id="calendar-input" aria-label="当天待办标题" placeholder="添加当天待办" autocomplete="off" maxlength="1000"><button aria-label="创建当天待办">+</button></form>
      <div id="calendar-list"></div>
    </div>
  </div>
</section>`;

const agendaStyles = `
.agenda { flex:1; min-height:0; display:flex; flex-direction:column; }
.agenda header { min-height:55px; }
.agenda header strong { font-size:18px; letter-spacing:.02em; }
.sort-label { display:flex; align-items:center; color:var(--muted); gap:4px; font-size:12px; }
.sort-label select { font-size:12px; font-weight:400; padding:5px 0; }
.agenda-form { display:flex; margin:0 14px 6px; border:1px solid var(--line); border-radius:8px; background:var(--line); }
.agenda-form input { background:none; border:0; width:100%; min-width:0; }
.agenda-form button { color:var(--accent-ink); min-width:34px; padding:2px 8px; font-size:18px; }
.agenda-scroll { flex:1; min-height:0; overflow:auto; padding:0 12px 10px; scrollbar-width:thin; }
.agenda-scroll h3 { color:var(--muted); opacity:1; margin:13px 6px 4px; font-weight:550; }
.agenda-row { min-height:33px; display:flex; gap:8px; align-items:center; padding:1px 6px; border-bottom:1px solid var(--line); }
.agenda-row > span:not(.record-title) { flex:none; font-size:11px; }
.agenda-check { flex:none; display:grid; place-items:center; width:16px; height:16px; border:1px solid var(--muted); border-radius:4px; padding:0; line-height:1; }
.agenda-check[aria-checked=true] { color:white; border-color:var(--accent); background:var(--accent); }
.agenda-title { min-width:0; flex:1; text-align:left; padding:5px 0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.done .agenda-title { color:var(--muted); text-decoration:line-through; }
.muted { color:var(--muted); }
.agenda-today { color:var(--accent-ink); }
.empty { margin:12px 6px; color:var(--muted); opacity:1; font-size:12px; }
.calendar-scroll { padding-inline:13px; display:flex; flex-direction:column; overflow:hidden; }
.calendar-tools { display:flex; align-items:center; gap:1px; }
.calendar-tools button { padding:0; width:25px; height:28px; font-size:19px; color:var(--muted); }
#month-today { font-weight:800; }
#calendar-grid { flex:none; display:grid; grid-template-columns:repeat(7,minmax(0,1fr)); column-gap:2px; row-gap:2px; margin-bottom:12px; }
.weekday { text-align:center; color:var(--muted); font-size:11px; line-height:21px; }
.calendar-day { position:relative; display:grid; align-content:center; justify-items:center; padding:0; height:32px; line-height:1; border-radius:7px; font-size:13px; }
.calendar-day[data-holiday]::before { content:attr(data-holiday); position:absolute; top:0; right:0; background:#09ce9c; color:white; width:10px; height:10px; border-radius:50%; font:8px/10px sans-serif; }
.calendar-day[data-holiday="班"]::before { background:#ff7270; }
.calendar-day.festival[aria-pressed=false] small { color:#09ce90; }
.calendar-day small { font-size:9px; margin-top:2px; }
.calendar-day[aria-current=date] { color:var(--accent-ink); box-shadow:inset 0 0 0 1px var(--accent); }
.calendar-day[aria-pressed=true] { background:var(--accent); color:#fff; }
.calendar-day[aria-pressed=true]:hover { background:var(--accent); }
.has-activity::after { content:""; position:absolute; bottom:2px; right:3px; width:3px; height:3px; border-radius:50%; background:currentColor; }
.agenda-day { display:flex; flex:1; flex-direction:column; min-height:0; border-top:1px solid var(--line); }
#calendar-list { min-height:0; overflow:auto; scrollbar-width:thin; }
.agenda-day .agenda-form { margin:5px 0; }
.record { color:var(--muted); }
.record-title { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.record small { white-space:nowrap; font-size:10px; }
@media (max-height:420px) {
  .calendar-scroll { display:block; overflow:auto; }
  .agenda-day { display:block; }
}
`;

module.exports = { mountAgendaPanel, agendaHtml, agendaStyles };
