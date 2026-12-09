const { askFocusCredit } = require("./focus-credit-dialog");
// Runs inside the local sandboxed panel. Vault strings are only assigned as text or values.
function mountFocusPanel() {
  const el = id => document.getElementById(id);
  let state;
  let data = { tasks: [], recent: [], today: "" };
  let selectedId = "";
  let tab = "tasks";
  let receive;
  let pending;
  let busy = false;

  const send = kind => {
    if (busy) return;
    busy = true;
    const action = { kind, taskId: selectedId, mode: el("mode").value,
      sessionId: state.activeFocus?.sessionId, revision: state.activeFocus?.revision };
    if (receive) {
      const resolve = receive;
      receive = null;
      resolve(action);
    } else {
      pending = action;
    }
  };
  window.nextFocusAction = () => {
    if (pending) {
      const action = pending;
      pending = null;
      return action;
    }
    busy = false;
    return new Promise(resolve => { receive = resolve; });
  };
  window.focusActionError = () => { el("message").textContent = "操作未保存，请重试"; };

  function taskButton(task) {
    const row = document.createElement("button");
    row.className = "task";
    const title = document.createElement("span");
    title.textContent = task.title;
    row.append(title);
    if (task.dueDate) {
      const date = document.createElement("small");
      date.textContent = task.dueDate;
      if (task.dueDate < data.today) date.className = "late";
      row.append(date);
    }
    row.onclick = () => {
      selectedId = task.id;
      el("picker").hidden = true;
      if (state.activeFocus) send("bind");
      render();
      el("binding").focus();
    };
    return row;
  }

  function renderTasks() {
    const list = el("list");
    list.replaceChildren();
    const query = el("search").value.trim().toLocaleLowerCase();
    let tasks = data.tasks.filter(t => t.title.toLocaleLowerCase().includes(query));
    if (tab === "recent") {
      const byId = new Map(tasks.map(t => [t.id, t]));
      tasks = data.recent.map(id => byId.get(id)).filter(Boolean);
    }
    const groups = new Map();
    for (const task of tasks) {
      let name = "最近专注";
      if (tab === "tasks") {
        if (!task.dueDate) name = "无日期";
        else if (task.dueDate < data.today) name = "已过期";
        else name = task.dueDate === data.today ? "今天" : "以后";
      }
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(task);
    }
    if (!query) list.append(taskButton({ id: "", title: "自由专注" }));
    for (const name of ["最近专注", "已过期", "今天", "以后", "无日期"]) {
      if (!groups.has(name)) continue;
      const heading = document.createElement("h3");
      heading.textContent = name;
      list.append(heading);
      for (const task of groups.get(name)) list.append(taskButton(task));
    }
    if (!tasks.length) {
      const empty = document.createElement("p");
      empty.textContent = query ? "没有匹配的任务" : tab === "recent" ? "还没有最近专注的任务" : "暂无待办任务";
      list.append(empty);
    }
    el("recent").setAttribute("aria-pressed", String(tab === "recent"));
    el("tasks").setAttribute("aria-pressed", String(tab === "tasks"));
  }

  function render() {
    const active = state.activeFocus;
    if (active) {
      selectedId = state.taskId || "";
      el("mode").value = state.mode;
    } else if (!data.tasks.some(t => t.id === selectedId)) {
      selectedId = "";
    }
    const selected = data.tasks.find(t => t.id === selectedId);
    el("binding").textContent = (active && state.taskId ? state.taskTitle : selected?.title || "专注") + "　›";
    el("mode").disabled = Boolean(active);
    const stoppedWatch = !active && el("mode").value === "stopwatch";
    el("time").textContent = stoppedWatch ? "00:00" : state.formattedDisplay;
    el("status").textContent = state.isPaused ? "已暂停" : active ? "专注中" : "";
    const progress = active && state.mode === "pomodoro" ? 1 - state.displaySeconds / active.plannedSeconds : 0;
    el("ring").style.setProperty("--progress", Math.max(0, Math.min(1, progress)) + "turn");
    el("primary").textContent = state.isRunning ? "暂停" : state.isPaused ? "继续" : "开始";
    el("end").hidden = !state.isPaused;
  }
  window.paintFocus = (snapshot, tasks) => {
    if (state?.activeFocus?.sessionId !== snapshot.activeFocus?.sessionId ||
        state?.activeFocus?.revision !== snapshot.activeFocus?.revision) {
      document.querySelector("dialog[open]")?.close();
      el("picker").hidden = true;
    }
    state = snapshot;
    if (tasks) {
      data = tasks;
      el("summary").textContent = `今日专注：${data.todayCount} 次 · ${data.todayMinutes} 分钟`;
    }
    render();
    if (tasks && !el("picker").hidden) renderTasks();
  };
  el("binding").onclick = () => {
    el("menu").hidden = true;
    el("search").value = "";
    el("picker").hidden = false;
    renderTasks();
    el("search").focus();
  };
  el("back").onclick = () => { el("picker").hidden = true; el("binding").focus(); };
  el("search").oninput = renderTasks;
  for (const id of ["recent", "tasks"]) el(id).onclick = () => { tab = id; renderTasks(); };
  el("mode").onchange = render;
  el("more").onclick = () => { el("menu").hidden = !el("menu").hidden; };
  el("exit").onclick = () => send("exit");
  el("primary").onclick = () => send(state.isRunning ? "pause" : state.isPaused ? "resume" : "start");
  el("end").onclick = () => send("end");
  document.onkeydown = e => {
    if (e.key !== "Escape") return;
    if (!el("picker").hidden) el("back").click();
    else if (!el("menu").hidden) el("menu").hidden = true;
    else send("dismiss");
  };
}

const panelHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-dailyflow-panel'; style-src 'unsafe-inline'">
<style>
:root { color-scheme:light dark; font:14px -apple-system,BlinkMacSystemFont,sans-serif; --accent:#4c70ff; --line:color-mix(in srgb, CanvasText 7%, transparent); }
* { box-sizing:border-box } [hidden] { display:none!important }
body { margin:0; background:Canvas; color:CanvasText; height:100vh; display:flex; flex-direction:column }
header,footer,.tabs,.actions { display:flex; align-items:center; gap:8px }
header,footer { padding:12px 16px; justify-content:space-between; border:0 }
select,button,input { font:inherit; color:inherit }
button,select { border:0; cursor:pointer; background:transparent; padding:7px 10px; border-radius:7px }
button:hover:enabled { background:var(--line) } button:disabled {cursor:default}
button:focus-visible,select:focus-visible,input:focus-visible {outline:2px solid var(--accent)}
select { font-size:18px; font-weight:650; padding-left:0 } #more {font-size:20px} #menu {position:absolute;right:12px;top:48px;z-index:3;background:Canvas;padding:5px;border:1px solid var(--line);border-radius:9px;box-shadow:0 4px 14px #0002}
main {flex:1;min-height:0;display:flex;align-items:center;justify-content:space-evenly;flex-direction:column}
#binding {max-width:88%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#ring {width:min(200px,40vh);aspect-ratio:1;display:grid;place-items:center;border-radius:50%;background:conic-gradient(var(--accent) var(--progress,0turn),var(--line) 0)}
.face {width:calc(100% - 7px);height:calc(100% - 7px);border-radius:50%;background:Canvas;display:grid;align-content:center;justify-items:center;gap:4px}
#time {font-size:40px;font-weight:450;font-variant-numeric:tabular-nums} small,#status,p {opacity:.72}
.actions button {min-width:110px;min-height:36px;border-radius:999px;border:1px solid var(--line)} #primary {background:var(--accent);color:white;border-color:transparent} #primary:hover {filter:brightness(1.08)}
footer {border:0;justify-content:space-around;font-size:12px}
footer svg {width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2} footer span {opacity:.27} footer strong {color:var(--accent)}
#picker {position:absolute;inset:55px 8px 45px;background:Canvas;border:1px solid var(--line);border-radius:12px;box-shadow:0 5px 18px #0002;padding:12px;display:flex;flex-direction:column;gap:8px}
.tabs button[aria-pressed=true] {color:var(--accent);background:var(--line)} #back {margin-left:auto}
input {background:Canvas;border:1px solid var(--line);border-radius:7px;padding:8px} #list {overflow:auto}
.task {width:100%;display:flex;justify-content:space-between;align-items:center;text-align:left;gap:6px}
.task span {overflow-wrap:anywhere} .task small {white-space:nowrap} .late {color:#bf5555}
h3 {font-size:12px;opacity:.65;margin:12px 8px 3px} #message {font-size:12px;text-align:center;color:#bf5555}
</style></head><body>
<header><select id="mode" aria-label="计时模式"><option value="pomodoro">番茄计时</option><option value="stopwatch">正计时</option></select><button id="more" aria-label="更多">···</button></header>
<div id="menu" hidden><button id="exit">退出顶部显示</button></div>
<main><button id="binding">专注　›</button><div id="ring"><div class="face"><output id="time"></output><small id="status"></small></div></div>
<div class="actions"><button id="primary">开始</button><button id="end" hidden>结束</button></div><small id="summary"></small></main><div id="message" role="status"></div>
<footer aria-label="导航"><span aria-label="任务" aria-disabled="true"><svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="4"/><path d="m7 12 3 3 7-7"/></svg></span><span aria-label="日历" aria-disabled="true"><svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M4 9h16m-13 5h2m3 0h2"/></svg></span><strong aria-label="专注"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="5" fill="currentColor"/></svg></strong><span aria-label="预留位置" aria-disabled="true">•••</span></footer>
<section id="picker" aria-label="选择专注任务" hidden><div class="tabs"><button id="recent">最近</button><button id="tasks">任务</button><button id="back" aria-label="返回">返回</button></div>
<input id="search" type="search" placeholder="搜索任务" aria-label="搜索任务"><div id="list"></div></section>
<script nonce="dailyflow-panel">window.askFocusCredit = ${askFocusCredit.toString()}; (${mountFocusPanel.toString()})();</script></body></html>`;

module.exports = { panelHtml };
