const INITIAL_STATE = {
  connectionStatus: "idle",
  snapshot: null
};

function formatSeconds(seconds) {
  const safe = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(safe / 60);
  const remainder = safe % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function reduceCompanionState(state = INITIAL_STATE, event = {}) {
  if (event.type === "state") {
    return {
      ...state,
      connectionStatus: state.connectionStatus === "update-required" ? "update-required" : "connected",
      snapshot: event.payload?.snapshot || null
    };
  }
  if (event.type === "connection") {
    return {
      ...state,
      connectionStatus: event.payload?.status || state.connectionStatus
    };
  }
  return state;
}

function selectViewModel(state = INITIAL_STATE) {
  const snapshot = state.snapshot;
  const activeFocus = snapshot?.activeFocus || null;
  const plannedSeconds = Math.max(1, activeFocus?.plannedSeconds || 1500);
  const displaySeconds = snapshot ? Math.max(0, snapshot.displaySeconds) : plannedSeconds;
  const progress = activeFocus?.mode === "pomodoro"
    ? clamp(1 - displaySeconds / plannedSeconds)
    : 0;

  let connectionLabel = "未连接";
  if (state.connectionStatus === "connected") {
    connectionLabel = "已连接";
  } else if (state.connectionStatus === "disconnected") {
    connectionLabel = "连接中断";
  } else if (state.connectionStatus === "update-required") {
    connectionLabel = "需要更新";
  } else if (state.connectionStatus === "not-installed") {
    connectionLabel = "未安装";
  }

  const isPaused = activeFocus?.status === "paused";
  const isRunning = activeFocus?.status === "running";
  const active = Boolean(activeFocus);

  return {
    connectionLabel,
    taskTitle: activeFocus?.taskTitle || "自由专注",
    timeText: snapshot?.formattedDisplay || formatSeconds(displaySeconds),
    progress,
    primaryAction: active ? (isPaused ? "resume" : "pause") : "start",
    primaryLabel: active ? (isPaused ? "继续" : "暂停") : "开始",
    controlsDisabled: state.connectionStatus !== "connected",
    active
  };
}

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

export {
  INITIAL_STATE,
  formatSeconds,
  reduceCompanionState,
  selectViewModel
};
