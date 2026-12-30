const { askFocusCredit } = require("./focus-credit-dialog");
const tomatoIcon = require("./focus-tomato");
// This page runs in the sandboxed timer window. Task names enter the DOM as text.
function mountWindowsPanel() {
  const el = id => document.getElementById(id);
  let state, data, pending, receive;
  let tab = "today";
  let busy = false;

  function send(kind, taskId) {
    if (busy || !state) return;
    busy = true;
    const action = { kind, taskId, phase: state.phase, sessionId: state.sessionId, revision: state.revision };
    if (receive) {
      receive(action);
      receive = null;
    } else pending = action;
  }

  window.nextFocusAction = () => {
    if (pending) {
      const action = pending;
      pending = null;
      return action;
    }
    busy = false;
    return new Promise(resolve => { receive = resolve; });
  };
  window.focusActionError = () => {
    el("message").textContent = "操作未保存，请重试";
    el("message").hidden = false;
  };

  function taskRow(task) {
    const row = document.createElement("button");
    row.className = "task";
    const title = document.createElement("span");
    title.textContent = task.title;
    row.append(title);
    if (task.dueDate) {
      const date = document.createElement("small");
      const [year, month, day] = task.dueDate.split("-");
      date.textContent = year === data.today.slice(0, 4) ? Number(month) + "月" + Number(day) + "日" : year + "/" + Number(month) + "/" + Number(day);
      if (task.dueDate < data.today) date.className = "late";
      row.append(date);
    }
    row.onclick = () => send("bind", task.id);
    return row;
  }

  function renderTasks() {
    const list = el("list");
    list.replaceChildren();
    const query = el("search").value.trim().toLocaleLowerCase();
    const tasks = data.tasks.filter(t => t.title.toLocaleLowerCase().includes(query))
      .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""));
    el("undated").hidden = !data.tasks.some(t => !t.dueDate);
    if (tab === "undated" && el("undated").hidden) tab = "today";
    if (!query) list.append(taskRow({ id: "", title: "自由专注" }));
    const groups = tab === "today" ? [
      ["已过期", tasks.filter(t => t.dueDate && t.dueDate < data.today)],
      ["今天", tasks.filter(t => t.dueDate === data.today)]
    ] : tab === "future" ? [["未来", tasks.filter(t => t.dueDate > data.today)]]
      : [["无日期", tasks.filter(t => !t.dueDate)]];
    for (const [label, items] of groups) {
      if (!items.length) continue;
      const heading = document.createElement("h3");
      heading.textContent = label;
      list.append(heading, ...items.map(taskRow));
    }
    if (groups.every(([, items]) => !items.length)) {
      const empty = document.createElement("p");
      empty.textContent = query ? "没有匹配的任务" : "暂无待办任务";
      list.append(empty);
    }
    for (const id of ["today", "future", "undated"]) el(id).setAttribute("aria-pressed", String(id === tab));
  }

  let lastPaint = 0, lastTasks = 0;
  window.paintFocus = (next, tasks, sequence = lastPaint + 1) => {
    if (tasks && sequence > lastTasks) {
      lastTasks = sequence;
      data = tasks;
      if (sequence <= lastPaint && state?.expanded) renderTasks();
    }
    if (sequence <= lastPaint) return;
    lastPaint = sequence;
    if (state?.progress !== next.progress) {
      el("ring").style.setProperty("--progress", Math.min(1, Math.max(0, next.progress)) + "turn");
    }
    if (state?.time !== next.time) el("time").textContent = next.time;
    if (state?.wait !== next.wait) el("wait").textContent = next.wait || "";
    if (state && state.phase === next.phase && state.sessionId === next.sessionId &&
        state.revision === next.revision && state.binding === next.binding && state.expanded === next.expanded && !tasks) {
      state = next;
      return;
    }
    const opened = next.expanded && !state?.expanded;
    const closed = !next.expanded && state?.expanded;
    if (state?.revision !== next.revision || state?.sessionId !== next.sessionId) {
      document.querySelector("dialog[open]")?.close();
    }
    state = next;
    const active = ["running", "paused"].includes(next.phase);
    const finished = next.phase === "finished";
    const resting = next.phase === "break";
    const ready = next.phase === "ready";
    el("toggle").hidden = !active;
    el("pauseIcon").hidden = next.phase !== "running";
    el("playIcon").hidden = next.phase !== "paused";
    el("toggle").title = next.phase === "paused" ? "继续" : "暂停";
    el("toggle").setAttribute("aria-label", el("toggle").title);
    el("rest").hidden = !finished;
    el("skip").hidden = !(resting || finished);
    el("tomato").hidden = !finished;
    el("binding").hidden = !(active || ready);
    el("taskName").textContent = next.binding;
    el("taskName").title = next.binding;
    el("label").hidden = !resting;
    el("next").hidden = !ready;
    el("wait").hidden = !finished;
    el("card").classList.toggle("complete", finished);
    el("card").classList.toggle("resting", resting);
    el("picker").hidden = !next.expanded;
    if (opened) { tab = "today"; el("search").value = ""; el("search").focus(); }
    if (next.expanded && data && (opened || tasks)) renderTasks();
    if (closed && (active || ready)) el("binding").focus();
  };

  el("toggle").onclick = () => send(state.phase === "paused" ? "resume" : "pause");
  el("binding").onclick = () => send(state.expanded ? "back" : "picker");
  el("back").onclick = () => send("back");
  el("close").onclick = () => send("close");
  el("rest").onclick = () => send("rest");
  el("skip").onclick = () => send("skip");
  el("next").onclick = () => send("next");
  el("message").onclick = () => { el("message").hidden = true; };
  el("search").oninput = renderTasks;
  for (const id of ["today", "future", "undated"]) el(id).onclick = () => { tab = id; renderTasks(); };
  document.onkeydown = e => { if (e.key === "Escape" && state?.expanded) send("back"); };
}

function windowsPanelHtml(getIcon) {
  const icon = name => getIcon(name)?.outerHTML || "";
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'nonce-dailyflow-win'">
<style>
:root{color-scheme:light dark;font:13px "Segoe UI","Microsoft YaHei UI",sans-serif;--blue:#5074ff;--muted:#82838a;--line:color-mix(in srgb,CanvasText 12%,Canvas)}
*{box-sizing:border-box} [hidden]{display:none!important} html{background:transparent} body{margin:0;height:100vh;overflow:hidden;border-radius:9px;box-shadow:inset 0 0 0 1px var(--line);color:CanvasText;background:color-mix(in srgb,Canvas 96%,transparent)} button,input{font:inherit;color:inherit}
button{cursor:pointer;border:0;background:transparent;padding:0} button,input,#list{-webkit-app-region:no-drag} button:focus-visible,input:focus-visible{outline:2px solid var(--blue);outline-offset:-2px}
#card{position:relative;height:74px;padding:8px 24px 8px 12px;display:flex;align-items:center;gap:11px;-webkit-app-region:drag;user-select:none}
#close{position:absolute;right:5px;top:2px;color:var(--muted);width:20px;height:20px;display:grid;place-items:center;border-radius:4px;z-index:1} #close svg{width:12px;height:12px} #close:hover{background:var(--line);color:CanvasText}
#ring{height:48px;width:48px;border-radius:50%;padding:3px;flex:none;background:conic-gradient(var(--blue) var(--progress,0turn),var(--line) 0)}
.face{background:Canvas;border-radius:50%;height:100%;display:flex;align-items:center;justify-content:center}
.face button{display:grid;place-items:center;height:32px;color:var(--blue)} #toggle,#next,.resting #skip{width:100%}.face span{display:flex}
.face svg{width:15px;height:15px;fill:currentColor;stroke-width:1.5px} #rest,#skip{width:20px} #rest{color:#12bc8e} #skip{color:#777} #rest svg,#skip svg{width:12px}
.info{display:flex;align-items:flex-start;flex-direction:column;min-width:0;gap:2px} #binding,#label{color:var(--muted);font-size:11px} #binding{max-width:100%;display:flex;align-items:center}
#binding svg{flex:none;width:11px;height:11px} #taskName{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
#time{font-size:20px;font-variant-numeric:tabular-nums} .complete #time{font-size:16px} #wait{font-size:11px;color:var(--muted);border:1px dashed var(--muted);border-radius:10px;padding:0 5px;font-variant-numeric:tabular-nums}
#tomato{width:32px;height:32px;flex:none} .resting{--rest:#0cce9b} .resting #ring{--blue:var(--rest)} .resting #time,.resting #label{color:var(--rest)} #message{position:absolute;bottom:0;left:0;background:Canvas;color:#b34242;font-size:11px}
#picker{height:calc(100vh - 74px);display:flex;flex-direction:column;padding:8px 12px;border-top:1px solid var(--line);gap:7px}
nav{display:flex;justify-content:center;gap:4px;position:relative} nav button{padding:4px 12px;border-radius:14px;color:var(--muted)}
nav [aria-pressed=true]{background:color-mix(in srgb,var(--blue) 11%,Canvas);color:var(--blue)} #back{position:absolute;right:0;padding:4px}
#search{border:0;border-radius:5px;background:var(--line);padding:7px 9px}#list{overflow:auto}h3,p{font-size:12px;margin:8px 4px}
.task{width:100%;display:flex;align-items:center;gap:7px;text-align:left;padding:6px 4px;border-radius:4px}
.task:before{content:"";width:10px;height:10px;border-radius:50%;border:1px solid var(--muted);flex:none}.task:hover{background:var(--line)}
.task span{flex:1;overflow-wrap:anywhere}.task small{color:var(--muted);white-space:nowrap}.task .late{color:#da4848}
</style></head><body>
<div id="card"><button id="close" title="关闭小窗" aria-label="关闭小窗">${icon("x")}</button>
<div id="ring"><div class="face"><button id="toggle" aria-label="暂停"><span id="pauseIcon">${icon("pause")}</span><span id="playIcon" hidden>${icon("play")}</span></button>
<button id="rest" title="开始休息" aria-label="开始休息" hidden>${icon("play")}</button><button id="skip" title="跳过休息" aria-label="跳过休息" hidden>${icon("square")}</button><button id="next" title="开始专注" aria-label="开始专注" hidden>${icon("play")}</button></div></div>
<img id="tomato" src="${tomatoIcon}" alt="番茄完成" hidden><div class="info"><button id="binding"><span id="taskName">专注</span>${icon("chevron-right")}</button>
<span id="label" hidden>休息中</span><output id="time"></output><small id="wait" aria-label="累计等待时间" hidden></small></div>
<button id="message" role="status" hidden></button></div>
<section id="picker" aria-label="选择专注任务" hidden><nav><button id="today">今天</button><button id="future">未来</button><button id="undated" hidden>无日期</button><button id="back" aria-label="收起">收起</button></nav>
<input type="search" id="search" placeholder="搜索任务" aria-label="搜索任务"><div id="list"></div></section>
<script nonce="dailyflow-win">window.askFocusCredit = ${askFocusCredit.toString()}; (${mountWindowsPanel.toString()})();</script></body></html>`;
}

module.exports = { windowsPanelHtml };
