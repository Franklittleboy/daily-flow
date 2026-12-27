const pad = value => String(value).padStart(2, "0");

function parseTime(text) {
  const parts = /^(\d{1,2})[:：]?(\d{2})$/.exec(text.trim());
  if (!parts || +parts[1] > 23 || +parts[2] > 59) return null;
  return pad(parts[1]) + ":" + parts[2];
}

function wheelValue(index, count) {
  return (index % count + count) % count;
}

function element(tag, cls, text) {
  const node = document.createElement(tag);
  node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Keep a full cycle above and below the selection. Recenter after scrolling stops or before reaching the outer edge.
function timeWheel(label, count, value, change) {
  const column = element("div", "daily-flow-time-wheel");
  column.tabIndex = 0;
  column.setAttribute("role", "spinbutton");
  column.setAttribute("aria-label", label);
  column.setAttribute("aria-valuemin", 0);
  column.setAttribute("aria-valuemax", count - 1);
  for (let i = 0; i < count * 3; i++) {
    const row = element("span", "", pad(i % count));
    row.setAttribute("aria-hidden", "true");
    column.append(row);
  }
  let index, height, settle;
  const select = (next, notify = true) => {
    if (next === index) return;
    column.children[index]?.classList.remove("is-current");
    index = next;
    column.children[index].classList.add("is-current");
    column.setAttribute("aria-valuenow", index % count);
    if (notify) change(index % count);
  };
  const place = (number, notify) => {
    select(count + wheelValue(number, count), notify);
    column.scrollTop = index * height;
  };
  column.onclick = event => {
    if (event.target.parentNode === column) place(Number(event.target.textContent));
  };
  column.onkeydown = event => {
    const steps = { ArrowDown: 1, ArrowUp: -1, PageDown: 5, PageUp: -5, Home: -index, End: count - 1 - index };
    if (!Object.hasOwn(steps, event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    place(index + steps[event.key]);
  };
  column.onscroll = () => {
    if (!column.isConnected) return;
    const next = Math.max(0, Math.min(count * 3 - 1, Math.round(column.scrollTop / height)));
    select(next);
    clearTimeout(settle);
    if (index < 3 || index >= count * 3 - 3) {
      place(index, false);
    } else if (index < count || index >= count * 2) {
      settle = setTimeout(() => { if (column.isConnected) place(index, false); }, 150);
    }
  };
  return { column, init() {
    height = column.firstChild.offsetHeight;
    place(value, false);
  } };
}

function timeField(label, value, { getIcon, mobile, onChange, initial }) {
  const field = element("div", "daily-flow-time-field");
  const input = element("input", "daily-flow-time-input");
  input.type = "text";
  input.placeholder = "--:--";
  input.value = value;
  input.readOnly = mobile;
  input.autocomplete = "off";
  input.setAttribute("aria-label", label);
  input.setAttribute("aria-haspopup", "dialog");
  input.setAttribute("aria-expanded", "false");
  field.append(input, getIcon("clock"));
  let panel;
  const hide = () => {
    const current = panel;
    panel = null;
    current?.remove();
    input.setAttribute("aria-expanded", "false");
  };
  const close = (accept = true) => {
    hide();
    const next = !input.value && onChange ? "" : parseTime(input.value);
    input.value = accept && next !== null ? next : value;
    if (input.value === value) return;
    value = input.value;
    onChange?.(value);
  };
  const open = () => {
    if (panel) return;
    input.focus({ preventScroll: true });
    const now = new Date();
    const start = parseTime(input.value) || initial?.() || pad(now.getHours()) + ":" + pad(now.getMinutes());
    const parts = start.split(":").map(Number);
    panel = element("div", "daily-flow-time-panel");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", label);
    const wheels = element("div", "daily-flow-time-wheels");
    const columns = [24, 60].map((count, i) => timeWheel(i ? "分钟" : "小时", count, parts[i], number => {
      parts[i] = number;
      input.value = parts.map(pad).join(":");
    }));
    wheels.append(columns[0].column, element("span", "", ":"), columns[1].column);
    const actions = element("div", "daily-flow-time-actions");
    const action = (title, handler) => {
      const button = element("button", "", title);
      button.type = "button";
      button.onclick = handler;
      actions.append(button);
    };
    if (onChange) action("清除", () => { input.value = ""; close(); });
    action("确定", () => { input.value = parts.map(pad).join(":"); close(); });
    panel.append(wheels, actions);
    panel.onmousedown = event => event.preventDefault();
    field.append(panel);
    input.setAttribute("aria-expanded", "true");
    if (panel.showPopover) {
      panel.popover = "manual";
      panel.showPopover();
    }
    const rect = input.getBoundingClientRect();
    const win = input.ownerDocument.defaultView;
    const above = rect.top - panel.offsetHeight - 4;
    const below = rect.bottom + 4;
    panel.style.left = Math.max(6, Math.min(rect.left, win.innerWidth - panel.offsetWidth - 6)) + "px";
    panel.style.top = Math.max(6, below + panel.offsetHeight <= win.innerHeight - 6 ? below : above) + "px";
    columns.forEach(wheel => wheel.init());
  };
  input.onclick = () => {
    open();
    if (!mobile) input.select();
  };
  input.oninput = hide;
  field.addEventListener("focusout", event => {
    if ((panel || event.target === input) && !field.contains(event.relatedTarget)) close();
  });
  field.onkeydown = event => {
    if (event.target.tagName === "BUTTON" && event.key === "Enter") return;
    if (event.key === "ArrowDown" && event.target === input) {
      open();
      panel.querySelector(".daily-flow-time-wheel").focus({ preventScroll: true });
    } else if (event.key === "Escape" || event.key === "Enter") {
      if (event.key === "Enter" && panel) panel.querySelector(".daily-flow-time-actions button:last-child").click();
      else close(event.key === "Enter");
      if (event.key === "Escape") input.blur();
      else input.focus({ preventScroll: true });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
  return field;
}

module.exports = { timeField, parseTime, wheelValue };
