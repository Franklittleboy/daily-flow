const { moodIcon } = require("./habit-icons");
const { groups, weekdays, newHabit, validate } = require("./habits");

const art = [
  "smile", "sun", "book-open", "camera", "dog", "glass-water", "moon", "languages", "hand-heart", "cat",
  "breakfast", "squat", "book", "speech", "newspaper", "rice", "running", "pencil", "calendar-check", "star",
  "banana", "yoga", "notebook", "growth", "film", "carrot", "pushups", "banknote", "work", "tv"
];
const names = "笑脸 太阳 阅读 摄影 遛狗 喝水 睡眠 外语 爱心 猫咪 早餐 深蹲 书本 沟通 新闻 吃饭 跑步 写作 日历 星星 香蕉 瑜伽 笔记 成长 电影 胡萝卜 俯卧撑 存钱 工作 电视".split(" ");
const drawings = {
  ice: ["冰淇淋", "#f18bec", "M9 13H23L16 28Z", "#ffb456", "M7 13a3 3 0 0 1 2-3a7 7 0 0 1 14 0q5 5-2 5H10Z"],
  stretch: ["拉伸", "#97e38b", "M11 11h5v8l10 4H10Z", "#4575e7", "M12 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M10 12h5l8 1v2h-8v5L7 24H4Z"],
  checklist: ["清单", "#7cc4fa", "M7 6h18v21H7Z", "#fff", "M11 4h10v3H11ZM10 11h12v1H10ZM10 15h12v1H10ZM10 19h9v1h-9Z", "#739af6"],
  eyes: ["护眼", "#d9ea5b", "M4 16Q16 1 28 16Q16 31 4 16Z", "#fff", "M10 16a6 6 0 1 0 12 0a6 6 0 1 0-12 0", "#5395f7"],
  paint: ["绘画", "#6f81ed", "M6 9Q20-1 27 16Q29 25 22 23Q20 16 13 22L5 19L15 15Z", "#fff273", "M10 10a2 2 0 1 0 4 0a2 2 0 1 0-4 0", "#6f81ed"],
  candy: ["糖果", "#f18bec", "M15 12h2v16h-2ZM8 12a8 8 0 1 0 16 0a8 8 0 1 0-16 0", "#fff", "M16 12Q20 7 16 4Q14 4 12 5ZM16 12Q21 16 24 12L23 8ZM16 12Q12 17 16 20L20 19ZM16 12Q11 8 8 12L9 16Z", "#ff9845"],
  swim: ["游泳", "#7cc4fa", "M16 14a3 3 0 1 0 6 0a3 3 0 1 0-6 0M7 18l5-3-2-5 8-5 1 2-6 5 4 7ZM4 21q3-4 6-1q3 2 6 0q3-3 6 0q3 2 6 0v3H4Z", "#fff"],
  health: ["健康", "#ff9bac", "M5 11q0-7 8-5q7 4 0 11l-6 7-4-4 4-4Q5 14 5 11", "#fff", "M11 14Q3 7 11 9Q18 7 11 14M17 22l6-10q6 1 4 6l-6 9Z", "#f45697"],
  teeth: ["刷牙", "#7cc4fa", "M6 11Q6 5 12 6L16 7L20 6Q28 5 25 15L22 24Q20 30 18 23Q16 15 14 23Q12 30 10 24Z", "#fff"],
  walk: ["步行", "#97e38b", "M13 14h5l4 12h-3l-4-7-5 7H7Z", "#4879eb", "M14 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M13 11h5l6 5-1 2-6-3v3h-5l1-4-4 5-2-1Z"]
};
const extra = {
  coffee: "☕", bike: "🚲", heart: "❤️", music: "🎵", apple: "🍎", briefcase: "💼", cloud: "☁️", "calendar-days": "📅",
  droplets: "💧", footprints: "👣", "list-checks": "✅", umbrella: "☂️", smartphone: "📱", telescope: "🔭", mountain: "⛰️",
  sunrise: "🌅", dumbbell: "🏋️", bed: "🛏️", "alarm-clock": "⏰", gift: "🎁", waves: "🌊", flower: "🌸", shirt: "👕", trees: "🌳"
};
const colors = ["#97e38b", "#fee068", "#7cc4fa", "#9fefed", "#fdb368", "#80f3cd", "#6f81ed", "#ff8585", "#ff9bac", "#f18bec"];
const paletteColors = "012345627880302241290977641137".split("").map(n => colors[n]);
const moods = ["laugh", "smile", "meh", "frown", "angry"];
const moodNames = ["开心", "愉快", "一般", "难过", "生气"];

function element(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}

function button(label, click, cls = "", text = label) {
  const el = element("button", cls, text);
  el.type = "button";
  el.title = label;
  el.setAttribute("aria-label", label);
  el.onclick = event => { event.stopPropagation(); click(event); };
  return el;
}

function iconButton(getIcon, icon, label, click, cls = "") {
  const el = button(label, click, "dfh-icon " + cls, "");
  el.append(getIcon(icon) || getIcon("circle"));
  return el;
}

function badge(getIcon, habit) {
  const el = element("span", "dfh-badge");
  el.style.backgroundColor = habit.color;
  if (habit.letter) el.textContent = habit.letter;
  else {
    const i = art.indexOf(habit.icon);
    if (i >= 0) {
      el.classList.add("dfh-art");
      el.style.backgroundPosition = (i % 10) * 100 / 9 + "% " + Math.floor(i / 10) * 50 + "%";
    } else if (Object.hasOwn(drawings, habit.icon)) {
      const [, , base, fill, detail, accent = "white"] = drawings[habit.icon];
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 32 32");
      svg.style.width = svg.style.height = "100%";
      for (const [d, color] of [[base, fill], [detail, accent]]) {
        if (!d) continue;
        const path = document.createElementNS(svg.namespaceURI, "path");
        path.setAttribute("d", d);
        path.setAttribute("fill", color);
        svg.append(path);
      }
      el.append(svg);
    } else if (Object.hasOwn(extra, habit.icon)) el.textContent = extra[habit.icon];
    else el.append(getIcon(habit.icon) || getIcon("smile"));
  }
  return el;
}

function field(type, value, label) {
  const input = element("input");
  input.type = type;
  input.setAttribute("aria-label", label);
  if (type === "checkbox") input.checked = value;
  else input.value = value;
  if (type === "number") {
    input.min = "0.000001";
    input.step = "any";
    input.required = true;
  }
  return input;
}

function select(choices, value, label) {
  const input = element("select");
  input.setAttribute("aria-label", label);
  for (const [key, name] of choices) {
    const option = element("option", "", name);
    option.value = key;
    input.append(option);
  }
  input.value = value;
  return input;
}

function row(parent, title, ...controls) {
  const line = element("div", "dfh-field");
  const content = element("div", "dfh-fields");
  content.append(...controls);
  line.append(element("span", "", title), content);
  parent.append(line);
  return line;
}

function dialog(ui, title, save, confirm = "确定") {
  const modal = new ui.Modal(ui.app);
  modal.modalEl.classList.add("dfh-modal");
  const form = element("form", "dfh");
  const body = element("div", "dfh-body");
  const error = element("div", "dfh-error");
  error.setAttribute("role", "alert");
  const actions = element("div", "dfh-actions");
  const submit = element("button", confirm === "删除" ? "mod-warning" : "mod-cta", confirm);
  actions.append(button("取消", () => modal.close()), submit);
  form.append(element("div", "dfh-dialog-title", title), body, error, actions);
  form.onsubmit = async event => {
    event.preventDefault();
    if (submit.disabled) return;
    submit.disabled = true;
    try {
      await save();
      modal.close();
    } catch (e) {
      error.textContent = e.message;
      submit.disabled = false;
    }
  };
  modal.contentEl.append(form);
  modal.open();
  return body;
}

// Keep the choice local until the inner confirmation. The outer form saves the habit.
function picker(body, anchor, cls, fill) {
  body.querySelector(".dfh-picker")?.remove();
  const panel = element("div", "dfh-picker " + cls);
  panel.setAttribute("role", "dialog");
  const close = () => {
    panel.remove();
    anchor.setAttribute("aria-expanded", "false");
    anchor.focus();
  };
  const apply = fill(panel);
  const actions = element("div", "dfh-actions");
  actions.append(button("取消", close), button("确定", () => { if (apply() !== false) close(); }, "mod-cta"));
  panel.append(actions);
  body.append(panel);
  anchor.setAttribute("aria-expanded", "true");
  panel.onkeydown = e => {
    if (e.key === "Escape" || (e.key === "Enter" && e.target.tagName === "INPUT")) {
      e.stopPropagation();
      e.preventDefault();
      if (e.key === "Escape") close();
      else actions.lastChild.click();
    }
  };
  if (panel.showPopover) {
    panel.popover = "auto";
    panel.ontoggle = e => {
      if (e.newState === "closed") {
        panel.remove();
        anchor.setAttribute("aria-expanded", "false");
      }
    };
    panel.showPopover();
    const rect = anchor.getBoundingClientRect();
    const win = body.ownerDocument.defaultView;
    panel.style.left = Math.max(6, Math.min(rect.left, win.innerWidth - panel.offsetWidth - 6)) + "px";
    const top = rect.bottom + 3;
    panel.style.top = Math.max(6, Math.min(top, win.innerHeight - panel.offsetHeight - 6)) + "px";
  }
  panel.querySelector("button")?.focus({ preventScroll: true });
}

function iconPicker(ui, body, anchor, h, update) {
  picker(body, anchor, "dfh-icon-picker", panel => {
    const draft = { ...h };
    const tabs = element("div", "dfh-icon-tabs");
    const grid = element("div", "dfh-palette");
    const text = element("div", "dfh-letter");
    const letter = field("text", h.letter || "", "文字图标");
    letter.placeholder = "文";
    const color = field("color", h.color, "背景色");
    text.append(letter, color);
    const preview = button("图案", () => change(false), "dfh-avatar", "");
    const type = button("文字图标", () => change(true), "dfh-avatar", "文");
    const refresh = () => {
      preview.replaceChildren(badge(ui.getIcon, { ...draft, letter: "" }));
      preview.style.setProperty("--choice-color", draft.color);
      for (const choice of grid.children) choice.setAttribute("aria-pressed", choice.dataset.icon === draft.icon);
      type.textContent = Array.from(letter.value.trim())[0] || "文";
      type.style.color = letter.value ? color.value : "";
    };
    function change(toText) {
      grid.hidden = toText;
      text.hidden = !toText;
      preview.setAttribute("aria-pressed", !toText);
      type.setAttribute("aria-pressed", toText);
      if (toText) letter.focus();
    }
    letter.oninput = color.oninput = refresh;
    tabs.append(preview, type);
    panel.append(tabs, grid, text);
    [...art, ...Object.keys(drawings), ...Object.keys(extra)].forEach((icon, i) => {
      const bg = paletteColors[i] || drawings[icon]?.[1] || colors[i % colors.length];
      const choice = button(names[i] || drawings[icon]?.[0] || extra[icon], () => {
        draft.icon = icon;
        draft.color = bg;
        refresh();
      }, "dfh-avatar", "");
      choice.dataset.icon = icon;
      choice.style.setProperty("--choice-color", bg);
      choice.append(badge(ui.getIcon, { icon, color: bg }));
      grid.append(choice);
    });
    change(Boolean(h.letter));
    refresh();
    return () => {
      const first = Array.from(letter.value.trim())[0];
      if (grid.hidden && !first) { letter.focus(); return false; }
      h.icon = draft.icon;
      h.color = grid.hidden ? color.value : draft.color;
      h.letter = grid.hidden ? first : "";
      update();
    };
  });
}

function startPicker(ui, body, anchor, initial, save) {
  const core = require("./core");
  picker(body, anchor, "dfh-start-picker", panel => {
    let selected = initial;
    let month = core.parseLocalDate(initial);
    const header = element("div", "dfh-picker-month");
    const caption = element("strong");
    const grid = element("div", "dfh-picker-grid");
    const draw = () => {
      const y = month.getFullYear(), m = month.getMonth();
      caption.textContent = y + "年" + (m + 1) + "月";
      grid.replaceChildren();
      const first = core.startOfWeek(new Date(y, m, 1), ui.weekStart);
      for (let i = 0; i < 7; i++) grid.append(element("span", "", weekdays[(first.getDay() + i) % 7]));
      for (let i = 0; i < 42; i++) {
        const d = core.addDays(first, i);
        const day = core.formatLocalDate(d);
        const b = button(day, () => { selected = day; month = d; draw(); }, "", d.getDate());
        const note = element("small", "", core.formatLunarDay(day));
        ui.subscriptions?.decorate(b, day, note);
        b.append(note);
        b.setAttribute("aria-pressed", day === selected);
        b.classList.toggle("is-muted", d.getMonth() !== m);
        grid.append(b);
      }
    };
    header.append(caption);
    for (const [step, icon, label] of [[-1,"chevron-left","上个月"], [0,"circle","今天"], [1,"chevron-right","下个月"]]) {
      header.append(iconButton(ui.getIcon, icon, label, () => {
        month = step ? new Date(month.getFullYear(), month.getMonth() + step, 1) : new Date();
        if (!step) selected = core.formatLocalDate(month);
        draw();
      }));
    }
    panel.append(header, grid);
    draw();
    return () => save(selected);
  });
}

function edit(ui, original, onSave) {
  const h = original ? { ...original, days: [...original.days] } : newHabit();
  const body = dialog(ui, original ? "编辑习惯" : "添加习惯", async () => {
    const reminders = [...times.querySelectorAll("input")].map(t => t.value);
    const once = mode.value === "once";
    Object.assign(h, {
      name: name.value.trim(), start: startDate, frequency: frequency.value,
      interval: +interval.value, weekly: +weekly.value, mode: mode.value,
      goal: once ? 1 : +goal.value, step: mode.value === "auto" ? +step.value : 1, unit: once ? "次" : unit.value.trim(),
      duration: duration.value === "custom" ? +custom.value : +duration.value, group: group.value,
      reminders: [...new Set(reminders)].sort(), autoLog: log.checked
    });
    if (motto.value.trim() && motto.value.trim() !== "自律给我自由") h.motto = motto.value.trim();
    else delete h.motto;
    validate(h);
    await onSave(h);
  });
  const name = field("text", h.name, "习惯名称");
  name.placeholder = "每天进步一点点";
  name.required = true;
  const avatar = button("选择习惯图标", () => iconPicker(ui, body, avatar, h, update), "dfh-avatar dfh-edit-icon", "");
  const update = () => avatar.replaceChildren(badge(ui.getIcon, h), ui.getIcon("pencil"));
  update();
  const header = row(body, "", name);
  header.firstChild.append(avatar);
  const frequency = select([["days", "按天"], ["weekly", "按周"], ["interval", "按时间间隔"]], h.frequency, "频率");
  const interval = field("number", h.interval, "间隔天数");
  interval.step = interval.min = "1";
  const weekly = select(Array.from({ length: 7 }, (_, i) => [i + 1, "每周 " + (i + 1) + " 天"]), h.weekly, "每周天数");
  const choice = button("选择频率", () => {
    frequencyRow.hidden = !frequencyRow.hidden;
    choice.setAttribute("aria-expanded", !frequencyRow.hidden);
  }, "dfh-choice");
  row(body, "频率", choice);
  const frequencyRow = row(body, "");
  frequencyRow.hidden = true;
  function showFrequency() {
    const days = element("div", "dfh-days");
    for (const d of [1, 2, 3, 4, 5, 6, 0]) {
      const b = button(weekdays[d], () => {
        h.days = h.days.includes(d) ? h.days.filter(n => n !== d) : [...h.days, d];
        showFrequency();
      });
      b.setAttribute("aria-pressed", h.days.includes(d));
      days.append(b);
    }
    const title = frequency.value === "days" ? (h.days.length === 7 ? "每天" : "每周" + h.days.map(n => weekdays[n]).join("、")) :
      frequency.value === "weekly" ? "每周 " + weekly.value + " 天" : "每 " + interval.value + " 天";
    choice.replaceChildren(title, ui.getIcon("chevron-down"));
    frequencyRow.lastChild.replaceChildren(frequency, ...(frequency.value === "days" ? [days] :
      frequency.value === "weekly" ? [weekly] : ["每", interval, "天"]));
  }
  frequency.onchange = weekly.onchange = interval.onchange = showFrequency;
  showFrequency();

  const mode = select([["once", "当天完成打卡"], ["auto", "当天完成一定量 · 自动记录"],
    ["manual", "当天完成一定量 · 手动记录"], ["all", "当天完成一定量 · 完成全部"]], h.mode, "目标");
  const goal = field("number", h.goal, "每天目标");
  const unit = field("text", h.unit, "单位");
  const step = field("number", h.step, "每次记录");
  row(body, "目标", mode);
  const quantity = row(body, "每天", goal, unit);
  const increment = row(body, "每次记录", step);
  mode.onchange = () => {
    quantity.hidden = goal.disabled = mode.value === "once";
    increment.hidden = step.disabled = mode.value !== "auto";
  };
  mode.onchange();
  let startDate = h.start;
  const start = button("开始日期", () => startPicker(ui, body, start, startDate, setDate), "dfh-choice", "");
  function setDate(day) {
    startDate = day;
    start.replaceChildren(day.replace("-", "年").replace("-", "月") + "日", ui.getIcon("chevron-down"));
  }
  setDate(startDate);
  row(body, "开始日期", start);
  const presets = [0, 7, 21, 30, 100, 365];
  const duration = select([...presets.map(n => [n, n ? n + " 天" : "永远"]), ["custom", "自定义"]],
    presets.includes(h.duration) ? h.duration : "custom", "坚持天数");
  const custom = field("number", h.duration || 21, "自定义坚持天数");
  custom.min = custom.step = "1";
  duration.onchange = () => { custom.hidden = custom.disabled = duration.value !== "custom"; };
  duration.onchange();
  row(body, "坚持天数", duration, custom).title = "累计打卡达到目标天数后停止提醒，保留记录";
  const group = select(groups.map(g => [g, g]), h.group, "所属分组");
  row(body, "所属分组", group);
  const motto = field("text", h.motto || "自律给我自由", "完成寄语");
  motto.placeholder = "自律给我自由";
  row(body, "完成寄语", motto);
  const times = element("div", "dfh-times");
  const add = iconButton(ui.getIcon, "plus", "添加提醒", () => addTime("09:00"));
  function addTime(value) {
    const wrap = element("div", "dfh-time");
    const input = field("time", value, "提醒时间");
    input.required = true;
    wrap.append(input, iconButton(ui.getIcon, "x", "删除提醒", () => wrap.remove()));
    times.insertBefore(wrap, add);
  }
  times.append(add);
  h.reminders.forEach(addTime);
  row(body, "提醒", times);
  const log = field("checkbox", h.autoLog, "自动弹出打卡日志");
  log.className = "mod-toggle";
  const toggle = element("label", "dfh-toggle");
  toggle.append(log, "自动弹出打卡日志");
  body.append(toggle);
  name.focus();
}

function journal(ui, day, record, save) {
  let mood = record?.mood;
  const body = dialog(ui, "记录日志 · " + day, () => save({ ...record, mood, note: note.value.trim() }));
  const choices = element("div", "dfh-moods");
  moods.forEach((icon, i) => {
    const choice = iconButton(moodIcon, icon, moodNames[i], () => {
      mood = mood === icon ? undefined : icon;
      [...choices.children].forEach((b, j) => b.setAttribute("aria-pressed", mood === moods[j]));
    });
    choice.setAttribute("aria-pressed", mood === icon);
    choices.append(choice);
  });
  const note = element("textarea");
  note.placeholder = "记录今天的感受";
  note.value = record?.note || "";
  body.append(choices, note);
  note.focus();
}

function quantity(ui, h, initial, save) {
  const amount = field("number", initial, "完成量");
  const body = dialog(ui, h.name, () => save(+amount.value));
  row(body, "完成量", amount, h.unit);
  amount.focus();
  amount.select();
}

module.exports = { element, button, iconButton, badge, field, dialog, edit, journal, quantity };
