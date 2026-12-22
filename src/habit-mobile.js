const { element: el, button, iconButton, badge } = require("./habit-dialogs");
const { checked, shift, summary } = require("./habits");

function blocks(done) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 400 240");
  svg.setAttribute("aria-hidden", "true");
  function shape(parent, tag, attrs) {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  }
  shape(svg, "path", { d: "M0 124H183L172 243H0Z", fill: "#243e94", opacity: .26 });
  function brick(x, y, top, left, right, studs = true) {
    const g = shape(svg, "g", { transform: "translate(" + x + " " + y + ")" });
    shape(g, "path", { d: "M0 29L58 0L116 29L58 58Z", fill: top });
    shape(g, "path", { d: "M0 29L58 58V96L0 67Z", fill: left });
    shape(g, "path", { d: "M58 58L116 29V67L58 96Z", fill: right });
    if (studs) for (const [cx, cy] of [[58, 12], [31, 26], [85, 26], [58, 40]]) {
      const stud = shape(g, "g", { transform: "translate(" + cx + " " + cy + ")" });
      shape(stud, "path", { d: "M-11 -4V4a11 5 0 0 0 22 0V-4Z", fill: left });
      shape(stud, "ellipse", { cx: 0, cy: -4, rx: 11, ry: 5, fill: top });
    }
    return g;
  }
  brick(171, 119, "#50df71", "#23c954", "#2cda57");
  brick(114, 147, "#ff7770", "#ce5354", "#ff5c5f", false);
  brick(114, 109, "#ffd267", "#eba911", "#ffc645");
  if (done) {
    const face = brick(139, 59, "#67aaff", "#4c91ea", "#559cfa");
    face.classList.add("dfh-final-block");
    shape(face, "path", { d: "M77 58v2m20-11v2M72 69Q89 78 105 55", stroke: "#3473c3", "stroke-width": 3, "stroke-linecap": "round", fill: "none" });
    for (const [x, y, color, w] of [[98,21,"#ff70db",13],[217,30,"#ff5855",5],[84,112,"#2de26a",6],
      [307,113,"#ffd467",3],[254,250,"#fd64df",5],[305,237,"#ffd467",9],[73,273,"#31eb56",11],[234,249,"#8beafa",2]]) {
      shape(svg, "path", { d: "M" + x + " " + y + "l" + (w > 6 ? w + " " + (x < 90 ? -w : w) : "0 0"),
        "stroke-width": w > 6 ? 6 : 2 * w, stroke: color, "stroke-linecap": "round" });
    }
  }
  return svg;
}

function swipeCheck(ui, commit) {
  const track = button("向右滑动打卡", event => {
    if (event.detail === 0) commit(event);
  }, "dfh-swipe", "");
  const knob = el("span", "dfh-knob");
  knob.append(ui.getIcon("check"));
  track.append(knob);
  let drag;
  track.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || drag) return;
    const limit = track.clientWidth - knob.offsetWidth;
    if (limit <= 0 || e.clientX > track.getBoundingClientRect().left + knob.offsetWidth + 8) return;
    track.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId, limit };
    track.classList.add("is-dragging");
  };
  const reset = () => {
    drag = null;
    track.classList.remove("is-dragging");
    knob.style.transform = "";
  };
  track.onpointermove = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(e.clientY - drag.y) > Math.max(12, dx)) return reset();
    knob.style.transform = "translateX(" + Math.min(drag.limit, Math.max(0, dx)) + "px)";
  };
  track.onpointercancel = track.onlostpointercapture = reset;
  track.onpointerup = e => {
    if (!drag || drag.id !== e.pointerId) return;
    const finish = e.clientX - drag.x >= drag.limit * .8 && Math.abs(e.clientY - drag.y) < drag.limit * .6;
    reset();
    if (finish) commit(e);
  };
  return track;
}

function front(ui, item, state, check, up) {
  const { habit: h, records, stats } = item;
  const day = state.day || ui.now;
  const record = records[day];
  const done = checked(record);
  const page = el("div", "dfh-front");
  const art = el("div", "dfh-blocks");
  art.append(blocks(done));
  const info = el("div", "dfh-front-info");
  info.append(el("div", "dfh-front-name", h.name));
  if (day !== ui.now) info.append(el("small", "", day));
  if (h.mode !== "once") {
    const amount = record?.amount || 0;
    const progress = el("div", "dfh-front-progress", amount + " / " + h.goal + " " + h.unit);
    const track = el("div");
    const fill = el("div");
    fill.style.width = Math.min(100, amount / h.goal * 100) + "%";
    track.append(fill);
    progress.append(track);
    info.append(progress);
  }
  const action = el("div", "dfh-front-action");
  if (done) {
    page.append(el("div", "dfh-stamp", "已完成"));
    const totals = el("div", "dfh-results");
    for (const [label, value] of [["总打卡",stats.total], ["最高连续",stats.longest], ["当前连续",stats.streak]]) {
      const stat = el("div");
      stat.append(el("strong", "", value), label);
      totals.append(stat);
    }
    totals.append(el("div", "dfh-motto", h.motto || "自律给我自由"));
    action.append(totals);
  } else if (h.archived || !stats.due(day)) {
    action.append(el("span", "", h.archived ? "已归档" : "当天无需打卡"));
  } else if (["skip", "miss"].includes(record?.status)) {
    action.append(button(record.status === "skip" ? "已跳过" : "未完成", check));
  } else {
    action.append(swipeCheck(ui, check));
  }
  page.append(art, info, action, iconButton(ui.getIcon, "chevron-up", "查看打卡数据", up, "dfh-up"));
  return page;
}

function mobileMenu(ui, root, actions) {
  const layer = el("div", "dfh-mobile-overlay");
  const panel = el("div", "dfh-mobile-menu");
  const close = () => layer.remove();
  layer.onclick = close;
  layer.onkeydown = e => {
    if (e.key === "Escape") { e.stopPropagation(); close(); }
  };
  function populate(options) {
    panel.replaceChildren();
    for (const [name, icon, handler] of options) {
      const b = button(name, () => {
        if (!handler) {
          populate([["番茄计时", "timer", () => ui.startFocus(actions.habit, "pomodoro")],
            ["正计时", "timer-reset", () => ui.startFocus(actions.habit, "stopwatch")]]);
        } else {
          close();
          ui.run(handler);
        }
      });
      b.prepend(ui.getIcon(icon) || ui.getIcon("circle"));
      panel.append(b);
    }
  }
  populate(actions.options);
  layer.append(panel);
  root.append(layer);
  panel.firstChild.focus({ preventScroll: true });
}

function annualData(item, year, now, weekStart) {
  const start = year + "-01-01";
  const end = year + "-12-31";
  const records = {};
  let amount = 0;
  const days = [];
  for (let day = start; day <= end; day = shift(day, 1)) {
    const record = item.records[day];
    const available = day <= now && day >= item.habit.start && (!item.habit.archived || day <= item.habit.archived);
    if (record && day <= now) {
      records[day] = record;
      amount += record.amount || 0;
    }
    days.push({ day, done: checked(records[day]), available });
  }
  const stats = summary(item.habit, records, now < end ? now : end, weekStart);
  return { days, count: stats.total, longest: stats.longest, amount: Number(amount.toFixed(6)) };
}

function yearPanel(ui, root, item, initialYear) {
  let year = initialYear;
  const overlay = el("div", "dfh-mobile-overlay dfh-year-overlay");
  const sheet = el("section", "dfh-year");
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-label", "更多");
  const head = el("div", "dfh-year-heading", "更多");
  const close = () => overlay.remove();
  const back = iconButton(ui.getIcon, "x", "关闭年度统计", close);
  head.prepend(back);
  const card = el("div", "dfh-card dfh-year-card");
  const draw = () => {
    const data = annualData(item, year, ui.now, ui.weekStart);
    const controls = el("div", "dfh-month");
    controls.append(iconButton(ui.getIcon, "chevron-left", "上一年", () => { year--; draw(); }),
      String(year), iconButton(ui.getIcon, "chevron-right", "下一年", () => { year++; draw(); }));
    const name = el("div", "dfh-year-name");
    name.append(badge(ui.getIcon, item.habit), item.habit.name);
    const grid = el("div", "dfh-heatmap");
    for (const month of [1,4,7,10]) {
      const label = el("span", "", month + "月");
      const index = data.days.findIndex(d => d.day.endsWith("-" + String(month).padStart(2,"0") + "-01"));
      label.style.gridArea = "1 / " + (Math.floor(index / 14) + 1);
      grid.append(label);
    }
    data.days.forEach(({ day, available, done }, i) => {
      const dot = el("i", done ? "is-done" : available ? "is-active" : "");
      dot.title = day + (done ? " 已打卡" : "");
      dot.style.gridArea = (2 + i % 14) + " / " + (1 + Math.floor(i / 14));
      grid.append(dot);
    });
    const totals = el("div", "dfh-results");
    for (const [n, label] of [[data.count,"年打卡"],[data.longest,"最高连续"],[data.amount,"完成量"]]) {
      const stat = el("div");
      const value = el("strong", "", n);
      if (label === "完成量") value.append(el("small", "", " " + item.habit.unit));
      stat.append(value, label);
      totals.append(stat);
    }
    card.replaceChildren(controls, name, grid, totals);
  };
  draw();
  sheet.append(head, card);
  overlay.append(sheet);
  overlay.onclick = e => { if (e.target === overlay) close(); };
  overlay.onkeydown = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  root.append(overlay);
  back.focus({ preventScroll: true });
}

function phoneDetail(ui, item, state, draw, parts) {
  const root = el("section", "dfh-right dfh-phone");
  const head = el("div", "dfh-phone-head");
  const scroll = el("div", "dfh-scroll dfh-phone-scroll");
  const stats = el("div", "dfh-phone-stats");
  const top = () => scroll.scrollTo({ top: 0, behavior: "smooth" });
  const up = () => scroll.scrollTo({ top: stats.offsetTop, behavior: "smooth" });
  head.append(iconButton(ui.getIcon, "chevron-left", "返回习惯列表", () => {
    state.detail = false;
    draw();
  }, "dfh-return"), button(item.habit.name, top, "dfh-phone-title"),
  iconButton(ui.getIcon, "ellipsis", "更多操作", () => mobileMenu(ui, root, parts.actions)));
  const data = el("section", "dfh-card dfh-data");
  const title = el("div", "dfh-subtitle", "打卡数据");
  const more = button("更多", () => yearPanel(ui, root, item, Number(state.month.slice(0,4))));
  more.append(ui.getIcon("chevron-right"));
  title.append(more);
  data.append(title, parts.metrics);
  stats.append(parts.month, data);
  if (parts.chart) {
    let origin;
    const plot = parts.chart.querySelector(".dfh-plot");
    plot.ontouchstart = e => { origin = e.touches.length === 1 ? e.touches[0] : null; };
    plot.ontouchcancel = () => { origin = null; };
    plot.ontouchend = e => {
      if (!origin) return;
      const dx = e.changedTouches[0].clientX - origin.clientX;
      const dy = e.changedTouches[0].clientY - origin.clientY;
      if (Math.abs(dx) > Math.max(45, 1.5 * Math.abs(dy))) {
        plot.querySelector(dx > 0 ? ".dfh-back" : ".dfh-next").click();
      }
      origin = null;
    };
    stats.append(parts.chart);
  }
  stats.append(parts.logs);
  scroll.append(front(ui, item, state, parts.check, up), stats);
  scroll.onscroll = () => {
    head.classList.toggle("is-up", scroll.scrollTop > scroll.clientHeight * .52);
    head.classList.toggle("is-over", scroll.scrollTop > scroll.clientHeight + 18);
  };
  root.append(scroll, head);
  return root;
}

module.exports = { phoneDetail, annualData };
