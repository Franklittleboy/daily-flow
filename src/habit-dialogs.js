const { moodIcon } = require("./habit-icons");
const { groups, weekdays, newHabit, validate } = require("./habits");

const icons = ["smile", "sun", "book-open", "coffee", "bike", "glass-water", "moon", "languages", "heart", "music",
  "apple", "briefcase", "book", "cloud", "calendar-days", "droplets", "footprints", "pencil", "list-checks", "star",
  "banana", "umbrella", "notebook", "hand-heart", "smartphone", "carrot", "telescope", "banknote", "mountain", "tv",
  "sunrise", "dumbbell", "bed", "alarm-clock", "dog", "gift", "waves", "flower", "shirt", "trees"];
const colors = ["#98e589", "#ffcf63", "#90bdf5", "#79ded2", "#ffad78", "#87e5cd", "#91a2ff", "#9ac9f3", "#ff878e", "#eda7c6"];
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
  else el.append(getIcon(habit.icon) || getIcon("smile"));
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

function edit(ui, original, onSave) {
  const h = original ? { ...original, days: [...original.days] } : newHabit();
  const body = dialog(ui, original ? "编辑习惯" : "添加习惯", async () => {
    const reminders = [...times.querySelectorAll("input")].map(t => t.value);
    const once = mode.value === "once";
    Object.assign(h, {
      name: name.value.trim(), start: start.value, frequency: frequency.value,
      interval: +interval.value, weekly: +weekly.value, mode: mode.value,
      goal: once ? 1 : +goal.value, step: mode.value === "auto" ? +step.value : 1, unit: once ? "次" : unit.value.trim(),
      duration: duration.value === "custom" ? +custom.value : +duration.value, group: group.value,
      reminders: [...new Set(reminders)].sort(), autoLog: log.checked
    });
    validate(h);
    await onSave(h);
  });
  const name = field("text", h.name, "习惯名称");
  name.placeholder = "每天进步一点点";
  name.required = true;
  const palette = element("div", "dfh-palette");
  palette.hidden = true;
  const avatar = button("选择习惯图标", () => { palette.hidden = !palette.hidden; }, "dfh-avatar", "");
  const update = () => avatar.replaceChildren(badge(ui.getIcon, h));
  update();
  const header = row(body, "", name);
  header.firstChild.append(avatar);
  const letter = field("text", h.letter || "", "文字图标");
  letter.placeholder = "文";
  letter.maxLength = 2;
  letter.oninput = () => { h.letter = Array.from(letter.value.trim())[0]; update(); };
  const color = field("color", h.color, "背景色");
  color.oninput = () => { h.color = color.value; update(); };
  palette.append(letter, color);
  icons.forEach((icon, i) => {
    const choice = button(icon, () => {
      h.icon = icon;
      h.letter = letter.value = "";
      color.value = h.color = colors[i % colors.length];
      update();
      palette.hidden = true;
    }, "dfh-avatar", "");
    choice.append(badge(ui.getIcon, { icon, color: colors[i % colors.length] }));
    palette.append(choice);
  });
  body.append(palette);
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
  const start = field("date", h.start, "开始日期");
  start.required = true;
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
