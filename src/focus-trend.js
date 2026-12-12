const { addDays, daysBetween, startOfWeek } = require("./core");

const sizes = { day: [7, 14, 30], week: [4, 8, 12] };

// Offset zero is today or the last day of the last complete week.
function trendSeries(sessions, unit, weekStartsOn, now = new Date()) {
  const step = unit === "week" ? 7 : 1;
  const last = step === 7 ? addDays(startOfWeek(now, weekStartsOn), -1) : now;
  const minutes = new Map();
  let oldest = 0;
  for (const session of sessions) {
    const offset = Math.floor(daysBetween(new Date(session.startedAt), last) / step);
    if (!Number.isFinite(offset) || offset < 0) continue;
    minutes.set(offset, (minutes.get(offset) || 0) + session.actualMinutes);
    oldest = Math.max(oldest, offset);
  }
  return { minutes, oldest, step, last };
}

function trendWindow(series, size, offset) {
  const max = Math.max(0, series.oldest + 1 - size);
  offset = Math.min(max, Math.max(0, Math.round(offset)));
  const bars = Array.from({ length: size }, (_, i) => {
    const index = offset + size - 1 - i;
    const end = addDays(series.last, -index * series.step);
    return { start: addDays(end, 1 - series.step), end, minutes: series.minutes.get(index) || 0 };
  });
  const average = Math.round(bars.reduce((sum, b) => sum + b.minutes, 0) / size);
  return { bars, average, max, offset };
}

function zoomRange(unit, view, direction, anchor) {
  const levels = sizes[unit];
  const size = levels[levels.indexOf(view.size) + direction] || view.size;
  return { size, offset: Math.round(view.offset + (view.size - size) * (1 - anchor)) };
}

function duration(minutes) {
  const h = Math.floor(minutes / 60);
  return h ? h + " 小时" + (minutes % 60 ? " " + minutes % 60 + " 分钟" : "") : minutes + " 分钟";
}

function shortDate(date) {
  return date.getMonth() + 1 + "/" + date.getDate();
}

function dateRange(a, b, today) {
  const year = a.getFullYear() !== today.getFullYear() || a.getFullYear() !== b.getFullYear();
  const format = d => (year ? d.getFullYear() + "/" : "") + shortDate(d);
  return format(a) + " – " + format(b);
}

function renderFocusTrend(section, data, state, el, expandButton) {
  const now = new Date();
  const panel = el("div", "daily-flow-trend");
  const header = el("div", "daily-flow-trend-row");
  const summary = el("div");
  const avg = el("strong");
  const dates = el("div", "daily-flow-trend-range");
  summary.append(avg, dates);
  const units = el("div", "daily-flow-trend-units");
  const actions = el("div", "daily-flow-trend-actions");
  actions.append(units, expandButton);
  header.append(summary, actions);
  const chart = el("div", "daily-flow-trend-chart");
  const axis = el("div", "daily-flow-trend-axis");
  const plot = el("div", "daily-flow-trend-plot");
  plot.tabIndex = 0;
  plot.setAttribute("role", "group");
  plot.setAttribute("aria-label", "专注时长。左右拖动或按方向键查看历史，双指或加减键缩放");
  const track = el("div", "daily-flow-trend-track");
  plot.appendChild(track);
  chart.append(axis, plot);
  const footer = el("div", "daily-flow-trend-row");
  const scale = el("div", "daily-flow-trend-scale");
  const less = el("button", "", "−");
  const more = el("button", "", "+");
  less.setAttribute("aria-label", "缩小，显示更长时间");
  more.setAttribute("aria-label", "放大，显示更短时间");
  const span = el("span");
  scale.append(less, span, more);
  const latest = el("button", "daily-flow-trend-latest");
  footer.append(scale, latest);
  const detail = el("div", "daily-flow-trend-detail");
  detail.setAttribute("aria-live", "polite");
  panel.append(header, chart, detail, footer);
  section.appendChild(panel);

  let series, view, windowData;
  function draw(offset) {
    const { size } = view;
    windowData = trendWindow(series, size, offset);
    const { bars, average } = windowData;
    view.offset = windowData.offset;
    const weekly = state.unit === "week";
    avg.textContent = (weekly ? "周均 " : "日均 ") + duration(average);
    dates.textContent = dateRange(bars[0].start, bars[size - 1].end, now);
    span.textContent = size + (weekly ? " 周" : " 天");
    less.disabled = size === sizes[state.unit].at(-1);
    more.disabled = size === sizes[state.unit][0];
    latest.hidden = !view.offset;
    latest.textContent = weekly ? "回到上周" : "回到今天";
    detail.textContent = "";
    const peak = Math.max(...bars.map(b => b.minutes));
    const interval = peak <= 60 ? 15 : peak <= 120 ? 30 : Math.ceil(peak / 240) * 60;
    const top = 4 * interval;
    axis.replaceChildren();
    for (let n = 4; n >= 0; n--) {
      const value = n * interval;
      axis.appendChild(el("span", "", value ? (top <= 60 ? value + "m" : value / 60 + "h") : "0"));
    }
    track.replaceChildren();
    for (const [i, bar] of bars.entries()) {
      const slot = el("div", "daily-flow-trend-slot");
      const fill = el("div", "daily-flow-trend-fill");
      fill.style.height = (bar.minutes / top * 100) + "%";
      const last = !view.offset && i === size - 1;
      const label = last ? (weekly ? "上周" : "今天") : shortDate(bar.start);
      bar.description = (weekly ? dateRange(bar.start, bar.end, now) : shortDate(bar.start)) + " · " + duration(bar.minutes);
      slot.setAttribute("aria-label", bar.description);
      slot.appendChild(fill);
      if (last) slot.addClass("is-latest");
      track.appendChild(slot);
      bar.label = label;
    }
    const counts = size <= 7 ? [size] : state.expanded ? [5, Math.min(14, size)] : [5];
    for (const count of counts) {
      const ticks = el("div", count > 7 ? "daily-flow-ticks-wide" : "daily-flow-ticks");
      for (let n = 0; n < count; n++) {
        const index = Math.round(n * (size - 1) / (count - 1));
        const tick = el("span", "daily-flow-trend-tick", bars[index].label);
        tick.style.left = "clamp(18px, " + ((index + 0.5) / size * 100) + "%, 100% - 18px)";
        ticks.appendChild(tick);
      }
      track.appendChild(ticks);
    }
    if (!peak) detail.textContent = "这段时间暂无专注记录";
  }

  function switchUnit(unit) {
    state.unit = unit;
    view = state[unit];
    series = trendSeries(data.focusSessions, unit, data.settings.weekStartsOn, now);
    for (const btn of units.children) btn.setAttribute("aria-pressed", String(btn.dataset.unit === unit));
    draw(view.offset);
  }
  for (const [unit, label] of [["day", "日"], ["week", "周"]]) {
    const button = el("button", "", label);
    button.dataset.unit = unit;
    button.addEventListener("click", () => switchUnit(unit));
    units.appendChild(button);
  }
  switchUnit(state.unit);
  function zoom(direction, anchor = 1) {
    const next = zoomRange(state.unit, view, direction, anchor);
    if (next.size === view.size) return;
    view.size = next.size;
    draw(next.offset);
  }
  less.addEventListener("click", () => zoom(1));
  more.addEventListener("click", () => zoom(-1));
  latest.addEventListener("click", () => draw(0));
  plot.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft") draw(view.offset + 1);
    else if (e.key === "ArrowRight") draw(view.offset - 1);
    else if (e.key === "+" || e.key === "=") zoom(-1);
    else if (e.key === "-") zoom(1);
    else if (e.key === "Home") draw(0);
    else return;
    e.preventDefault();
  });

  function fraction(x) {
    const rect = plot.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  }
  function inspect(x) {
    const index = Math.min(view.size - 1, Math.floor(fraction(x) * view.size));
    const slots = track.querySelectorAll(".daily-flow-trend-slot");
    slots.forEach((slot, i) => slot.classList.toggle("is-picked", i === index));
    detail.textContent = windowData.bars[index].description;
  }

  const points = new Map();
  let startX, startOffset, distance, dragged;
  function pinch() {
    const [a, b] = points.values();
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  }
  plot.addEventListener("pointerdown", e => {
    if (e.button !== 0 || points.size >= 2) return;
    track.style.transform = "";
    plot.setPointerCapture(e.pointerId);
    points.set(e.pointerId, e);
    dragged = points.size === 2;
    if (dragged) distance = pinch();
    startX = e.clientX;
    startOffset = view.offset;
  });
  plot.addEventListener("pointermove", e => {
    if (!points.has(e.pointerId)) {
      if (e.pointerType === "mouse" && !points.size) inspect(e.clientX);
      return;
    }
    points.set(e.pointerId, e);
    if (points.size === 2) {
      const next = pinch();
      if (next > 0 && (next > distance * 1.3 || next < distance / 1.3)) {
        const [a, b] = points.values();
        zoom(next > distance ? -1 : 1, fraction((a.clientX + b.clientX) / 2));
        distance = next;
      }
      return;
    }
    const delta = e.clientX - startX;
    if (!dragged && Math.abs(delta) < 5) return;
    dragged = true;
    const offset = Math.max(0, Math.min(windowData.max, startOffset + delta * view.size / plot.clientWidth));
    if (Math.round(offset) !== view.offset) draw(offset);
    track.style.transform = "translateX(" + ((offset - view.offset) * 100 / view.size) + "%)";
  });
  function release(e) {
    if (!points.delete(e.pointerId)) return;
    track.style.transform = "";
    if (!dragged && e.type === "pointerup") inspect(e.clientX);
    if (points.size) {
      startX = points.values().next().value.clientX;
      startOffset = view.offset;
    }
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) plot.addEventListener(event, release);

  let wheel = 0, lastWheel = 0, zooming = false;
  plot.addEventListener("wheel", e => {
    const zoomGesture = e.ctrlKey || e.metaKey;
    if (!zoomGesture && !e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
    e.preventDefault();
    if (e.timeStamp - lastWheel > 180 || zooming !== zoomGesture) wheel = 0;
    lastWheel = e.timeStamp;
    zooming = zoomGesture;
    wheel += (zooming ? e.deltaY : -(e.deltaX || e.deltaY)) * (e.deltaMode === 1 ? 18 : 1);
    const threshold = zooming ? 24 : Math.max(1, plot.clientWidth / view.size);
    if (Math.abs(wheel) < threshold) return;
    if (zooming) {
      zoom(Math.sign(wheel), fraction(e.clientX));
      wheel = 0;
    } else {
      const steps = Math.trunc(wheel / threshold);
      draw(view.offset + steps);
      wheel -= steps * threshold;
    }
  }, { passive: false });
}

module.exports = { trendSeries, trendWindow, zoomRange, renderFocusTrend };
