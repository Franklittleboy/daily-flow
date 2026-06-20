import { INITIAL_STATE, reduceCompanionState, selectViewModel } from "./state.js";

document.documentElement.dataset.platform = navigator.platform;

let state = INITIAL_STATE;

const card = document.querySelector(".focus-card");
const primaryButton = document.querySelector(".focus-progress");
const taskEl = document.querySelector(".focus-task");
const timeEl = document.querySelector(".focus-time");
const statusEl = document.querySelector(".focus-status");
const moreButton = document.querySelector(".focus-more");
const closeButton = document.querySelector(".focus-close");

function render() {
  const view = selectViewModel(state);
  taskEl.textContent = view.taskTitle;
  timeEl.textContent = view.timeText;
  statusEl.textContent = view.connectionLabel;
  primaryButton.textContent = view.primaryLabel;
  primaryButton.dataset.action = view.primaryAction;
  primaryButton.setAttribute("aria-label", view.primaryLabel);
  primaryButton.disabled = view.controlsDisabled;
  moreButton.disabled = view.controlsDisabled;
  card.dataset.active = view.active ? "true" : "false";
  card.style.setProperty("--focus-progress", String(view.progress));
}

function dispatchNative(action, payload = {}) {
  const invoke = globalThis.__TAURI__?.core?.invoke;
  const command = ({
    start: "start",
    pause: "pause",
    resume: "resume",
    menu: "menu",
    hide: "hide"
  })[action] || action;
  if (typeof invoke === "function") {
    return invoke(command, payload);
  }
  return Promise.resolve();
}

primaryButton.addEventListener("click", () => {
  dispatchNative(primaryButton.dataset.action || "start");
});
moreButton.addEventListener("click", () => {
  dispatchNative("menu");
});
closeButton.addEventListener("click", () => {
  dispatchNative("hide");
});

globalThis.addEventListener("companion-state", (event) => {
  state = reduceCompanionState(state, event.detail);
  render();
});

const tauriListen = globalThis.__TAURI__?.event?.listen;
if (typeof tauriListen === "function") {
  tauriListen("companion-state", (event) => {
    state = reduceCompanionState(state, event.payload);
    render();
  });
}

render();
