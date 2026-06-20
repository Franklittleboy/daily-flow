import assert from "node:assert/strict";
import test from "node:test";

import {
  INITIAL_STATE,
  formatSeconds,
  reduceCompanionState,
  selectViewModel
} from "./state.js";

test("formatSeconds keeps a compact MM:SS clock", () => {
  assert.equal(formatSeconds(0), "00:00");
  assert.equal(formatSeconds(65), "01:05");
  assert.equal(formatSeconds(1500), "25:00");
});

test("idle view model shows free focus fallback", () => {
  const view = selectViewModel(INITIAL_STATE);
  assert.equal(view.connectionLabel, "未连接");
  assert.equal(view.taskTitle, "自由专注");
  assert.equal(view.timeText, "25:00");
  assert.equal(view.progress, 0);
  assert.equal(view.primaryAction, "start");
  assert.equal(view.primaryLabel, "开始");
  assert.equal(view.controlsDisabled, true);
  assert.equal(view.active, false);
});

test("running view model uses snapshot text and progress", () => {
  const state = reduceCompanionState(INITIAL_STATE, {
    type: "state",
    payload: {
      snapshot: {
        activeFocus: {
          mode: "pomodoro",
          status: "running",
          taskTitle: "Write docs",
          plannedSeconds: 1500
        },
        displaySeconds: 900,
        formattedDisplay: "15:00"
      }
    }
  });

  const view = selectViewModel(state);
  assert.equal(view.connectionLabel, "已连接");
  assert.equal(view.taskTitle, "Write docs");
  assert.equal(view.timeText, "15:00");
  assert.equal(view.progress, 0.4);
  assert.equal(view.primaryAction, "pause");
  assert.equal(view.primaryLabel, "暂停");
  assert.equal(view.controlsDisabled, false);
  assert.equal(view.active, true);
});

test("paused and disconnected states disable controls correctly", () => {
  let state = reduceCompanionState(INITIAL_STATE, {
    type: "state",
    payload: {
      snapshot: {
        activeFocus: {
          mode: "stopwatch",
          status: "paused",
          taskTitle: "",
          plannedSeconds: 1500
        },
        displaySeconds: 321,
        formattedDisplay: "05:21"
      }
    }
  });
  state = reduceCompanionState(state, { type: "connection", payload: { status: "disconnected" } });

  const view = selectViewModel(state);
  assert.equal(view.connectionLabel, "连接中断");
  assert.equal(view.taskTitle, "自由专注");
  assert.equal(view.timeText, "05:21");
  assert.equal(view.primaryAction, "resume");
  assert.equal(view.primaryLabel, "继续");
  assert.equal(view.controlsDisabled, true);
  assert.equal(view.active, true);
});

test("update required state wins over connection status and clamps progress", () => {
  let state = reduceCompanionState(INITIAL_STATE, {
    type: "state",
    payload: {
      snapshot: {
        activeFocus: {
          mode: "pomodoro",
          status: "running",
          taskTitle: "Deep work",
          plannedSeconds: 1500
        },
        displaySeconds: -10,
        formattedDisplay: "00:00"
      }
    }
  });
  state = reduceCompanionState(state, { type: "connection", payload: { status: "update-required" } });

  const view = selectViewModel(state);
  assert.equal(view.connectionLabel, "需要更新");
  assert.equal(view.progress, 1);
  assert.equal(view.controlsDisabled, true);
});
