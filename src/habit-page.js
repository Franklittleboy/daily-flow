const { statIcon, moodIcon } = require("./habit-icons");
const { formatLocalDate: key, parseLocalDate: date, startOfWeek } = require("./core");
const { groups, weekdays, today, shift, progress, checked } = require("./habits");
const { element: el, button, iconButton, badge, field, dialog, edit, journal, quantity } = require("./habit-dialogs");
const { bindTaskDrag } = require("./task-drag");

function menu(ui, event, actions) {
  event.preventDefault();
  event.stopPropagation();
  if (!ui.mobile && ui.view && actions.some(([, , action]) => Array.isArray(action))) {
    return desktopMenu(ui, event, actions);
  }
  const popup = new ui.Menu();
  for (const [title, icon, handler, active] of actions) {
    popup.addItem(item => {
      item.setTitle(title).setIcon(icon).onClick(() => {
        if (Array.isArray(handler)) menu(ui, new MouseEvent("click", event), handler);
        else ui.run(handler);
      });
      if (active !== undefined) item.setChecked(active);
    });
  }
  popup.showAtMouseEvent(event);
}

function mark(ui, item, day, action, amount) {
  const { habit, records } = item;
  const old = records[day];
  const next = progress(habit, old, action, amount);
  return ui.store.record(habit, day, old, next).then(saved => {
    if (saved && habit.autoLog && checked(saved) && !checked(old)) log(ui, habit, day, saved);
  });
}

function log(ui, habit, day, record) {
  journal(ui, day, record, next => {
    if (!record && !next.note && !next.mood) return;
    return ui.store.record(habit, day, record, next);
  });
}

function focusOption(ui, habit) {
  return ["开始专注", "circle-dot", [
    ["番茄计时", "timer", () => ui.startFocus(habit, "pomodoro")],
    ["正计时", "timer-reset", () => ui.startFocus(habit, "stopwatch")]
  ]];
}

function contextActions(ui, item, day, event, source) {
  const { habit, records } = item;
  if (habit.archived) return;
  const options = [
    focusOption(ui, habit),
    ["记录日志", "notebook-pen", () => log(ui, habit, day, records[day])],
    ["跳过打卡", "panel-top", () => mark(ui, item, day, "skip")],
    ["未完成", "x", () => mark(ui, item, day, "miss")]
  ];
  if (source === "calendar" || records[day]?.status) {
    options.push(["重置", "rotate-cw", () => records[day]?.status && mark(ui, item, day, "reset")]);
  }
  menu(ui, event, options);
}

function desktopMenu(ui, event, options) {
  const view = ui.view;
  const panel = el("div", "dfh dfh-context");
  const target = event.currentTarget;
  const sub = el("div", "dfh-focus-sub");
  const invoke = handler => {
    view.closeFloatingPopup?.();
    ui.run(handler);
  };
  sub.hidden = true;
  for (const [name, icon, handler] of options) {
    const nested = Array.isArray(handler);
    const open = () => {
      sub.hidden = !nested;
      if (!nested) return;
      sub.replaceChildren();
      for (const [label, , action, active] of handler) {
        const choice = button(label, () => invoke(action));
        if (active) choice.append(ui.getIcon("check"));
        sub.append(choice);
      }
      const bounds = panel.getBoundingClientRect();
      const frame = panel.parentElement.getBoundingClientRect();
      sub.style.top = Math.min(b.offsetTop - 4, frame.bottom - bounds.top - sub.offsetHeight - 6) + "px";
      sub.classList.toggle("is-left", bounds.right + sub.offsetWidth > frame.right && bounds.left - frame.left >= sub.offsetWidth);
    };
    const b = button(name, () => nested ? open() : invoke(handler));
    const symbol = ui.getIcon(icon) || ui.getIcon("circle");
    if (icon === "panel-top" || icon === "notebook-pen") {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", icon === "panel-top" ? "M7 14h10m-3-3 3 3-3 3"
        : "M4 5a2.5 2.5 0 0 1 5 0v14l-2.5 3L4 19ZM4 7h5m4-2h5m-5 5h8m-8 5h4m-4 5h7");
      if (icon === "notebook-pen") symbol.replaceChildren();
      symbol.append(path);
    }
    b.prepend(symbol);
    if (nested) {
      b.append(ui.getIcon("chevron-right"));
      b.onkeydown = e => {
        if (e.key === "ArrowRight") { open(); sub.firstChild.focus(); }
      };
    }
    b.onmouseenter = open;
    panel.append(b);
  }
  panel.append(sub);
  const { clientX: left, clientY: top } = event;
  const anchored = event.type === "click" && target?.classList.contains("dfh-icon");
  const anchor = anchored ? target : { left, right: left, top, bottom: top };
  view.showFloatingPopup(panel, anchor, anchored, () => target?.classList.remove("is-menu-open"));
  if (!panel.isConnected) return;
  target?.classList.add("is-menu-open");
  panel.firstChild.focus({ preventScroll: true });
}

function dayMenu(ui, item, day, event, source) {
  if (source && ui.view && !ui.mobile) return contextActions(ui, item, day, event, source);
  const { habit, records } = item;
  const record = records[day];
  const options = [["记录日志", "notebook-pen", () => log(ui, habit, day, record)]];
  if (ui.startFocus && !habit.archived) options.unshift(focusOption(ui, habit));
  if (habit.mode !== "once") {
    options.push(["修改完成量", "pencil", () =>
      quantity(ui, habit, record?.amount || habit.goal, value => mark(ui, item, day, "set", value))]);
  }
  if (!checked(record)) {
    options.push(["跳过打卡", "skip-forward", () => mark(ui, item, day, "skip")],
      ["未完成", "x", () => mark(ui, item, day, "miss")]);
  }
  if (record?.status) options.push(["重置", "rotate-cw", () => mark(ui, item, day, "reset")]);
  menu(ui, event, options);
}

function checkIn(ui, item, day, event) {
  const { habit, records } = item;
  const record = records[day];
  if (record?.status && record.status !== "partial") return dayMenu(ui, item, day, event);
  if (habit.mode === "manual") quantity(ui, habit, "", value => mark(ui, item, day, "add", value));
  else ui.run(() => mark(ui, item, day, "add"));
}

function circle(ui, item, day, calendar = false) {
  const { habit, records, stats } = item;
  const record = records[day];
  const state = record?.status || "empty";
  const enabled = !habit.archived && day >= habit.start && day <= ui.now && (stats.due(day) ||
    (habit.frequency === "weekly" && !stats.end));
  const label = { done: "已完成", miss: "未完成", skip: "已跳过", partial: "继续打卡", empty: "打卡" }[state];
  const b = button(day + " " + label + (record?.amount ? " " + record.amount + habit.unit : ""),
    event => checkIn(ui, item, day, event), "dfh-circle is-" + state, "");
  b.disabled = !enabled;
  if (enabled) {
    let timer;
    b.oncontextmenu = event => {
      clearTimeout(timer);
      if (timer === null) return event.preventDefault();
      dayMenu(ui, item, day, event);
    };
    b.ontouchstart = event => {
      const { clientX, clientY } = event.touches[0];
      timer = setTimeout(() => {
        if (b.isConnected) dayMenu(ui, item, day, new MouseEvent("contextmenu", { clientX, clientY }));
        timer = null;
      }, 500);
    };
    b.ontouchend = event => {
      if (timer === null && event.cancelable) event.preventDefault();
      clearTimeout(timer);
    };
    b.ontouchcancel = b.ontouchmove = () => clearTimeout(timer);
  }
  if (calendar && checked(record) && habit.style === "icon") b.append(badge(ui.getIcon, habit));
  else if (state === "partial") b.style.setProperty("--progress", Math.min(100, record.amount / habit.goal * 100) + "%");
  else if (state !== "empty") b.append(ui.getIcon({ done: "check", skip: "skip-forward", miss: "x" }[state]));
  return b;
}

function habitMenu(ui, item, event, detail) {
  const h = item.habit;
  const update = changes => ui.store.save({ ...h, ...changes }, h);
  const actions = [];
  if (!h.archived) actions.push(["编辑", "pencil", () => edit(ui, h, update)]);
  if (event && ui.startFocus && !h.archived) actions.push(focusOption(ui, h));
  if (detail) {
    actions.push(["打卡样式", "check-square", [
      ["对勾", "check", () => update({ style: "check" }), h.style === "check"],
      ["习惯图标", "smile", () => update({ style: "icon" }), h.style === "icon"]
    ]]);
  }
  actions.push([h.archived ? "取消归档" : "归档", "archive", () => update({ archived: h.archived ? null : today() })],
    ["删除", "trash-2", () => {
      const body = dialog(ui, "删除习惯", () => update({ deleted: true }), "删除");
      body.append(el("p", "", "确定删除「" + h.name + "」及其打卡记录？如需保留查看，可选择归档。"));
    }]);
  menu(ui, event, actions);
}

function habitRow(ui, item, day, open, last) {
  const { habit: h, stats, records } = item;
  const row = el("div", "dfh-row");
  const info = button(h.name, open, "dfh-info", "");
  const title = el("span", "dfh-name", h.name);
  const meta = el("span", "dfh-meta");
  meta.append(statIcon("zap", !stats.total), stats.total + "天", statIcon("flame", !stats.streak), stats.streak + "天");
  if (h.duration) meta.append(stats.end ? "已达成" : "目标 " + h.duration + " 天");
  if (day && h.mode !== "once" && !checked(records[day])) {
    meta.append((records[day]?.amount || 0) + "/" + h.goal + h.unit);
  }
  const text = el("span", "dfh-text");
  text.append(title, meta);
  info.append(badge(ui.getIcon, h), text);
  row.append(info);
  row.dataset.habitId = h.id;
  if (!day && !h.archived) {
    const week = el("div", "dfh-week");
    for (let i = -6; i <= 0; i++) week.append(circle(ui, item, shift(last, i)));
    row.append(week);
  } else if (day && !h.archived && stats.due(day)) {
    const check = circle(ui, item, day);
    row.append(check);
    let start;
    info.addEventListener("touchstart", event => { start = event.touches[0]; }, { passive: true });
    info.addEventListener("touchend", event => {
      const end = event.changedTouches[0];
      if (start && end.clientX - start.clientX > 65 && Math.abs(end.clientY - start.clientY) < 28) {
        if (event.cancelable) event.preventDefault();
        check.click();
      }
    });
  }
  row.oncontextmenu = event => {
    if (event.pointerType === "touch") return event.preventDefault();
    habitMenu(ui, item, event);
  };
  return row;
}

function reorder(ui, row, item, items) {
  const h = item.habit;
  bindTaskDrag(row.firstChild, h.name, (hit, y) => {
    const element = hit.closest(".dfh-row");
    if (!element || element === row || !row.closest(".dfh-list")?.contains(element)) return;
    const box = element.getBoundingClientRect();
    return { element, side: y < box.top + box.height / 2 ? "before" : "after" };
  }, target => {
    const rest = items.map(i => i.habit).filter(other => other !== h);
    const index = rest.findIndex(other => other.id === target.element.dataset.habitId);
    if (index < 0) return;
    const group = rest[index].group;
    const pos = index + (target.side === "after" ? 1 : 0);
    const before = rest[pos - 1]?.order;
    const after = rest[pos]?.order;
    const order = before === undefined ? after - 1024 : after === undefined ? before + 1024 : (before + after) / 2;
    ui.run(() => ui.store.save({ ...h, order, group }, h));
  });
}

function dateStrip(ui, state, items, draw) {
  const strip = el("div", "dfh-strip");
  const move = delta => {
    const last = shift(state.last, delta);
    state.last = last > ui.now ? ui.now : last;
    if (state.day) state.day = state.last;
    draw();
  };
  const back = iconButton(ui.getIcon, "chevron-left", "上七天", () => move(-7), "dfh-back");
  const next = iconButton(ui.getIcon, "chevron-right", "下七天", () => move(7), "dfh-next");
  next.disabled = state.last === ui.now;
  strip.append(back, next);
  let start;
  strip.ontouchstart = e => { start = e.touches[0]; };
  strip.ontouchend = e => {
    const end = e.changedTouches[0];
    if (start && Math.abs(end.clientX - start.clientX) > 45 && Math.abs(end.clientY - start.clientY) < 25) {
      move(end.clientX > start.clientX ? -7 : 7);
    }
  };
  for (let i = -6; i <= 0; i++) {
    const day = shift(state.last, i);
    const due = items.filter(item => item.stats.due(day) && item.records[day]?.status !== "skip");
    const count = due.filter(item => checked(item.records[day])).length;
    const b = button(day, () => { state.day = state.day === day ? null : day; draw(); }, "dfh-day", "");
    b.classList.toggle("is-today", day === ui.now);
    b.setAttribute("aria-pressed", day === state.day);
    const ring = el("span", "dfh-circle");
    if (count && count === due.length) {
      ring.classList.add("is-done");
      ring.append(ui.getIcon("check"));
    } else if (count) {
      ring.classList.add("is-partial");
      ring.style.setProperty("--progress", count * 100 / due.length + "%");
    }
    b.append(el("span", "", "周" + weekdays[date(day).getDay()]), el("strong", "", date(day).getDate()), ring);
    strip.append(b);
  }
  return strip;
}

function settings(ui) {
  const show = field("checkbox", ui.app.loadLocalStorage("daily-flow-habit-tasks") !== false, "显示习惯");
  const calendar = field("checkbox", ui.app.loadLocalStorage("daily-flow-habit-calendar") !== false, "日历显示习惯");
  const body = dialog(ui, "打卡设置", () => {
    ui.app.saveLocalStorage("daily-flow-habit-tasks", show.checked);
    ui.app.saveLocalStorage("daily-flow-habit-calendar", calendar.checked);
    ui.store.refresh();
  });
  const label = el("label", "dfh-toggle");
  label.append(show, "在“收集箱”、“今天”、“最近7天”中显示");
  const calendarLabel = el("label", "dfh-toggle");
  calendarLabel.append(calendar, "在日历“周视图”、“月视图”中显示");
  body.append(label, calendarLabel);
}

function renderList(ui, state, draw) {
  const left = el("section", "dfh-left");
  const head = el("div", "dfh-toolbar");
  const title = button(state.archive ? "已归档" : "习惯", event => menu(ui, event,
    ["坚持中", "已归档"].map((label, i) => [label, i ? "archive" : "check-circle", () => {
      state.archive = Boolean(i);
      state.selected = null;
      state.detail = false;
      state.day = i ? null : ui.now;
      state.last = ui.now;
      draw();
    }, Boolean(i) === state.archive])), "dfh-title");
  title.append(ui.getIcon("chevron-down"));
  head.append(title, iconButton(ui.getIcon, state.grid ? "list" : "layout-grid", state.grid ? "列表视图" : "卡片视图", () => {
    state.grid = !state.grid;
    ui.app.saveLocalStorage("daily-flow-habit-grid", state.grid);
    draw();
  }));
  const add = () => edit(ui, null, async h => {
    await ui.store.save(h);
    state.day = h.start <= ui.now && ui.store.overview(ui.now, ui.weekStart).find(i => i.habit.id === h.id)?.stats.due(ui.now) ? ui.now : null;
    state.last = ui.now;
    state.selected = h.id;
    state.center = ui.now;
    state.month = ui.now.slice(0, 7);
    state.archive = state.detail = false;
    draw();
  });
  if (!state.archive) head.append(iconButton(ui.getIcon, "plus", "添加习惯", add));
  head.append(iconButton(ui.getIcon, "ellipsis", "习惯选项", e => menu(ui, e, [["设置", "settings", () => settings(ui)]])));
  left.append(head);
  const items = ui.store.overview(ui.now, ui.weekStart).filter(item => Boolean(item.habit.archived) === state.archive);
  if (!state.archive) {
    left.append(dateStrip(ui, state, items, draw));
    const filter = el("div", "dfh-filter");
    if (state.day) {
      const d = date(state.day);
      filter.append(ui.getIcon("list-filter"), (state.day.slice(0, 4) === ui.now.slice(0, 4) ? "" : d.getFullYear() + "年") +
        (d.getMonth() + 1) + "月" + d.getDate() + "日",
        iconButton(ui.getIcon, "x", "清除日期筛选", () => { state.day = null; draw(); }));
    }
    if (state.last !== ui.now) filter.append(button("今天", () => { state.day = state.last = ui.now; draw(); }));
    left.append(filter);
  }
  const visible = items.filter(i => !state.day || i.stats.due(state.day));
  const selected = visible.find(i => i.habit.id === state.selected) || visible[0];
  if (state.selected !== selected?.habit.id) {
    state.selected = selected?.habit.id;
    state.month = (state.day || ui.now).slice(0, 7);
    state.center = state.day || ui.now;
    state.detail = false;
  }
  const list = el("div", "dfh-list");
  for (const group of groups) {
    const members = visible.filter(i => i.habit.group === group);
    if (!members.length) continue;
    if (group !== "其他" || members.length !== visible.length) {
      const toggle = button(group + " " + members.length, () => {
        if (state.fold.has(group)) state.fold.delete(group);
        else state.fold.add(group);
        draw();
      }, "dfh-group");
      toggle.prepend(ui.getIcon(state.fold.has(group) ? "chevron-right" : "chevron-down"));
      list.append(toggle);
      if (state.fold.has(group)) continue;
    }
    const grid = el("div", state.grid ? "dfh-grid" : "dfh-stack");
    for (const item of members) {
      const row = habitRow(ui, item, state.day, () => {
        if (state.selected !== item.habit.id) {
          state.month = (state.day || ui.now).slice(0, 7);
          state.center = state.day || ui.now;
        }
        state.selected = item.habit.id;
        state.detail = true;
        draw();
      }, state.last);
      if (selected === item) row.classList.add("is-selected");
      if (!state.archive) reorder(ui, row, item, items);
      grid.append(row);
    }
    list.append(grid);
  }
  if (!visible.length) {
    const empty = el("div", "dfh-empty", state.archive ? "暂无已归档习惯" : items.length ? "当天没有需要打卡的习惯" : "还没有习惯");
    if (!state.archive) empty.append(items.length ? button("查看全部习惯", () => { state.day = null; draw(); }) : button("添加习惯", add));
    list.append(empty);
  }
  left.append(list);
  return { left, selected };
}

function metrics(ui, item, state, draw) {
  const cards = el("div", "dfh-stats");
  const s = item.stats.monthStats(state.month);
  const data = [
    ["map-pin-check", "月打卡", s.count, "天"],
    ["zap", "总打卡", s.total, "天"],
    ["percent", "月完成率", s.rate, "%"],
    ["flame", state.longest ? "最长连续" : "当前连续", state.longest ? s.longest : s.streak, "天"]
  ];
  if (item.habit.mode !== "once") {
    const unit = item.habit.unit === "次" ? "Count" : item.habit.unit;
    data.push(["chart-column", "月完成量", s.amount, unit], ["chart-no-axes-column", "总完成量", s.all, unit]);
  }
  for (const [icon, name, count, unit] of data) {
    const card = el("div", "dfh-card");
    const title = el("div", "dfh-stat-label", name);
    title.prepend(statIcon(icon));
    if (icon === "flame") title.append(iconButton(ui.getIcon, "arrow-left-right", "切换连续天数", () => {
      state.longest = !state.longest;
      draw();
    }));
    const value = el("div", "dfh-value");
    value.append(el("strong", "", count), unit);
    card.append(title, value);
    cards.append(card);
  }
  return cards;
}

function monthGrid(ui, item, state, draw) {
  const card = el("div", "dfh-card dfh-calendar");
  const head = el("div", "dfh-month");
  const first = date(state.month + "-01");
  const month = first.getMonth();
  const year = first.getFullYear();
  const move = offset => {
    state.month = offset ? key(new Date(year, month + offset, 1)).slice(0, 7) : ui.now.slice(0, 7);
    state.center = state.month === ui.now.slice(0, 7) ? ui.now : state.month + "-15";
    draw();
  };
  const caption = (year === date(ui.now).getFullYear() ? "" : year + "年") +
    ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十", "十一", "十二"][month] + "月";
  head.append(iconButton(ui.getIcon, "chevron-left", "上个月", () => move(-1)),
    button("回到本月", () => move(0), "", caption), iconButton(ui.getIcon, "chevron-right", "下个月", () => move(1)));
  const days = el("div", "dfh-dates");
  const start = key(startOfWeek(first, ui.weekStart));
  for (let i = 0; i < 7; i++) days.append(el("span", "", "周" + weekdays[date(shift(start, i)).getDay()]));
  for (let i = 0; i < 42; i++) {
    const day = shift(start, i);
    const cell = el("div", "dfh-cell", date(day).getDate());
    if (day === ui.now) cell.classList.add("is-today");
    if (!day.startsWith(state.month)) cell.classList.add("is-out");
    const b = circle(ui, item, day, true);
    cell.append(b);
    cell.onclick = () => b.click();
    days.append(cell);
  }
  card.append(head, days);
  return card;
}

function chart(ui, item, state, draw) {
  const card = el("div", "dfh-card dfh-chart");
  card.append(el("div", "dfh-subtitle", "每日完成量 (" + item.habit.unit + ")"));
  const plot = el("div", "dfh-plot");
  const days = Array.from({ length: 17 }, (_, i) => shift(state.center, i - 8));
  const max = Math.max(item.habit.goal, ...days.map(d => item.records[d]?.amount || 0));
  const axis = el("div", "dfh-axis");
  for (let n = 5; n >= 0; n--) axis.append(el("span", "", Number((max * n / 5).toFixed(3))));
  const bars = el("div", "dfh-bars");
  for (const day of days) {
    const amount = item.records[day]?.amount || 0;
    const bar = el("div", "dfh-bar");
    bar.title = day + " · " + amount + item.habit.unit;
    bar.style.height = (amount / max) * 100 + "%";
    bar.append(el("span", day === ui.now ? "is-today" : "", date(day).getDate()));
    bars.append(bar);
  }
  const step = n => { state.center = shift(state.center, n); draw(); };
  plot.append(axis, bars, iconButton(ui.getIcon, "chevron-left", "前七天", () => step(-7), "dfh-back"),
    iconButton(ui.getIcon, "chevron-right", "后七天", () => step(7), "dfh-next"));
  card.append(plot);
  return card;
}

function journalDays(records) {
  return Object.keys(records).filter(day => records[day].note || records[day].mood).sort().reverse();
}

function logs(ui, item) {
  const card = el("div", "dfh-card dfh-logs");
  const head = el("div", "dfh-subtitle", "记录日志");
  const { habit, records } = item;
  const days = journalDays(records);
  const writable = !habit.archived && ui.now >= habit.start;
  const add = () => log(ui, habit, ui.now, records[ui.now]);
  if (writable && days.length) head.append(iconButton(ui.getIcon, "plus", "记录今日日志", add));
  card.append(head);
  if (!days.length) {
    card.append(writable ? button("记录今日日志", add, "dfh-log-add", "＋ 记录今日日志") : el("div", "dfh-log-add", "暂无日志"));
  }
  for (const day of days) {
    const record = records[day];
    const d = date(day);
    const title = (d.getFullYear() === date(ui.now).getFullYear() ? "" : d.getFullYear() + "年") +
      (d.getMonth() + 1) + "月" + d.getDate() + "日 周" + weekdays[d.getDay()];
    const line = button(title, () => log(ui, habit, day, record), "dfh-log");
    line.disabled = Boolean(habit.archived);
    const dot = el("span", "dfh-log-dot");
    if (checked(record)) dot.append(ui.getIcon("check"));
    line.prepend(dot);
    if (record.mood) line.append(moodIcon(record.mood));
    if (record.note) line.append(el("span", "dfh-note", record.note));
    card.append(line);
  }
  return card;
}

function renderDetail(ui, item, state, draw) {
  const right = el("section", "dfh-right");
  if (!item) return right;
  const head = el("div", "dfh-toolbar");
  head.append(iconButton(ui.getIcon, "chevron-left", "返回习惯列表", () => { state.detail = false; draw(); }, "dfh-return"),
    badge(ui.getIcon, item.habit), el("div", "dfh-title", item.habit.name),
    iconButton(ui.getIcon, "ellipsis", "更多操作", e => habitMenu(ui, item, e, true)));
  const scroll = el("div", "dfh-scroll");
  scroll.append(metrics(ui, item, state, draw), monthGrid(ui, item, state, draw));
  if (item.habit.mode !== "once") scroll.append(chart(ui, item, state, draw));
  scroll.append(logs(ui, item));
  right.append(head, scroll);
  return right;
}

function initialState(ui, selected) {
  const day = today();
  return {
    day, last: day, month: day.slice(0, 7), center: day, archive: false,
    selected, detail: Boolean(selected), fold: new Set(),
    grid: ui.app.loadLocalStorage("daily-flow-habit-grid") === true
  };
}

function renderHabits(main, view, ui) {
  const state = view.habitState ||= initialState(ui);
  const page = el("div", "dfh dfh-page");
  main.append(page);
  function draw() {
    const id = state.selected;
    const top = page.querySelector(".dfh-scroll")?.scrollTop || 0;
    const listTop = page.querySelector(".dfh-list")?.scrollTop || 0;
    ui.now = today();
    if (state.now && state.now !== ui.now && state.last === state.now) {
      if (state.day === state.now) state.day = ui.now;
      if (state.month === state.now.slice(0, 7)) state.month = ui.now.slice(0, 7);
      if (state.center === state.now) state.center = ui.now;
      state.last = ui.now;
    }
    state.now = ui.now;
    const { left, selected } = renderList(ui, state, draw);
    const right = renderDetail(ui, selected, state, draw);
    page.classList.toggle("is-detail", Boolean(selected && state.detail));
    page.replaceChildren(left, right);
    left.querySelector(".dfh-list").scrollTop = listTop;
    if (selected && id === selected.habit.id) right.querySelector(".dfh-scroll").scrollTop = top;
  }
  draw();
  return draw;
}

function calendarHabits(view, ui, now = today()) {
  if (ui.app.loadLocalStorage("daily-flow-habit-calendar") === false) return null;
  const items = ui.store.overview(now, ui.weekStart);
  return day => {
    const entries = [];
    if (day > now) return entries;
    for (const item of items) {
      const { habit, records, stats } = item;
      const completed = checked(records[day]);
      if (!completed && (day !== now || habit.archived || !stats.due(day) ||
          ["skip", "miss"].includes(records[day]?.status))) continue;
      entries.push({ habit, completed, open: bar => calendarPopup(view, ui, item, day, bar) });
    }
    return entries;
  };
}

function calendarPopup(view, ui, item, day, bar) {
  const { habit: h, records } = item;
  const record = records[day];
  const panel = el("div", "dfh dfh-calendar-popup");
  const title = el("div", "dfh-popup-title");
  title.append(badge(ui.getIcon, h), el("span", "dfh-name", h.name));
  panel.append(title);
  if (h.mode !== "once") {
    const amount = record?.amount || 0;
    const track = el("div", "dfh-track");
    const fill = el("div");
    fill.style.width = Math.min(100, amount / h.goal * 100) + "%";
    fill.style.backgroundColor = h.color;
    track.append(fill);
    panel.append(el("div", "dfh-quantity", amount + "/" + h.goal + " " + h.unit), track);
  }
  if (!h.archived) {
    const actions = el("div", "dfh-popup-buttons");
    const action = (label, handler, primary = false) => actions.append(button(label, () => {
      view.closeFloatingPopup();
      ui.run(handler);
    }, primary ? "is-primary" : ""));
    if (h.mode === "auto" || (h.mode !== "manual" && !checked(record))) {
      action(h.mode === "auto" ? "+" + h.step + " " + h.unit : "打卡", () => mark(ui, item, day, "add"), true);
    }
    if (h.mode !== "once") {
      action("手动记录", () => quantity(ui, h, "", value => mark(ui, item, day, "manual", value)), h.mode === "manual");
    }
    if (record?.status) action("重置", () => mark(ui, item, day, "reset"));
    panel.append(actions);
  }
  view.showFloatingPopup(panel, bar);
}

function renderHabitTasks(container, view, ui) {
  const section = el("div", "dfh dfh-tasks");
  container.append(section);
  function draw() {
    section.replaceChildren();
    if (ui.app.loadLocalStorage("daily-flow-habit-tasks") === false) return;
    ui.now = today();
    const list = ui.store.overview(ui.now, ui.weekStart).filter(i => !i.habit.archived && i.stats.due(ui.now));
    if (!list.length) return;
    section.append(el("div", "dfh-group", "习惯 " + list.length));
    for (const item of list) {
      section.append(habitRow(ui, item, ui.now, () => {
        view.section = "habits";
        view.activeTaskDetailId = null;
        view.habitState = initialState(ui, item.habit.id);
        view.render();
      }));
    }
  }
  draw();
  return draw;
}

module.exports = { renderHabits, renderHabitTasks, initialState, journalDays, calendarHabits };
