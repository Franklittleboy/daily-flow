function cloneActiveFocus(activeFocus) {
  if (!activeFocus) return null;
  const copy = { ...activeFocus };
  if (copy.allocations) copy.allocations = copy.allocations.map(part => ({ ...part }));
  return copy;
}

function normalizeNow(now) {
  if (now instanceof Date) {
    return now;
  }
  return new Date();
}

function isoNow(now) {
  return normalizeNow(now).toISOString();
}

function activeSeconds(activeFocus, now = new Date()) {
  if (!activeFocus) {
    return 0;
  }
  const startedAt = Date.parse(activeFocus.startedAt);
  if (!Number.isFinite(startedAt)) {
    return 0;
  }
  if (activeFocus.mode === "stopwatch") {
    const endedAt = activeFocus.status === "paused" && activeFocus.pausedAt
      ? Date.parse(activeFocus.pausedAt)
      : normalizeNow(now).getTime();
    return Math.max(0, Math.round((endedAt - startedAt) / 1000) - activeFocus.pausedSeconds);
  }

  const endedAt = activeFocus.status === "paused" && activeFocus.pausedAt
    ? Date.parse(activeFocus.pausedAt)
    : normalizeNow(now).getTime();
  return Math.max(0, Math.round((endedAt - startedAt) / 1000) - activeFocus.pausedSeconds);
}

function remainingSegmentSeconds(focus, now) {
  const allocated = (focus.allocations || []).reduce((total, part) => total + part.seconds, 0);
  return Math.max(0, activeSeconds(focus, now) - allocated);
}

function displaySeconds(activeFocus, now = new Date()) {
  if (!activeFocus) {
    return 0;
  }
  if (activeFocus.mode === "stopwatch") {
    return activeSeconds(activeFocus, now);
  }
  return Math.max(0, activeFocus.plannedSeconds - activeSeconds(activeFocus, now));
}

function formatSeconds(seconds) {
  const safeSeconds = Math.max(0, Math.round(seconds));
  const minutes = Math.floor(safeSeconds / 60);
  const remainder = safeSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function isPomodoroComplete(activeFocus, now = new Date()) {
  return Boolean(activeFocus && activeFocus.mode === "pomodoro" && displaySeconds(activeFocus, now) === 0);
}

class FocusTimerController {
  constructor(options = {}) {
    this.defaultFocusMinutes = Number.isFinite(options.defaultFocusMinutes) && options.defaultFocusMinutes > 0
      ? Math.round(options.defaultFocusMinutes)
      : 25;
    this.now = typeof options.now === "function" ? options.now : () => new Date();
    this.createId = typeof options.createId === "function" ? options.createId : (() => `focus-${Date.now()}`);
    this.persistActiveFocus = typeof options.persistActiveFocus === "function"
      ? options.persistActiveFocus
      : (async () => {});
    this.recordSession = typeof options.recordSession === "function"
      ? options.recordSession
      : (async () => {});
    this.activeFocus = cloneActiveFocus(options.activeFocus);
    this.listeners = new Set();
    this.inFlightEnd = null;
    this.destroyed = false;
  }

  subscribe(listener) {
    if (typeof listener !== "function") {
      return () => {};
    }
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  snapshot(now = this.now()) {
    const activeFocus = cloneActiveFocus(this.activeFocus);
    const plannedSeconds = activeFocus ? activeFocus.plannedSeconds : this.defaultFocusMinutes * 60;
    const seconds = activeFocus ? displaySeconds(activeFocus, now) : plannedSeconds;
    return {
      activeFocus,
      mode: activeFocus?.mode || "pomodoro",
      status: activeFocus?.status || "idle",
      taskId: activeFocus?.taskId || null,
      taskTitle: activeFocus?.taskTitle || "自由专注",
      displaySeconds: seconds,
      formattedDisplay: formatSeconds(seconds),
      isRunning: activeFocus?.status === "running",
      isPaused: activeFocus?.status === "paused"
    };
  }

  async start(input, now = this.now()) {
    if (this.activeFocus) {
      throw new Error("A focus session is already active");
    }
    const startedAt = normalizeNow(now);
    const next = {
      sessionId: this.createId(),
      mode: input?.mode === "stopwatch" ? "stopwatch" : "pomodoro",
      status: "running",
      taskId: typeof input?.taskId === "string" && input.taskId ? input.taskId : null,
      taskTitle: typeof input?.taskTitle === "string" && input.taskTitle.trim() ? input.taskTitle.trim() : "自由专注",
      startedAt: startedAt.toISOString(),
      pausedAt: null,
      pausedSeconds: 0,
      plannedSeconds: this.defaultFocusMinutes * 60,
      revision: 1,
      updatedAt: startedAt.toISOString()
    };
    return this.saveTransition(next, startedAt);
  }

  async pause(now = this.now(), expected) {
    const current = this.requireActiveFocus();
    this.assertExpected(current, expected);
    if (current.status !== "running") {
      throw new Error("Focus session is not running");
    }
    const pausedAt = normalizeNow(now);
    const next = {
      ...current,
      status: "paused",
      pausedAt: pausedAt.toISOString(),
      revision: current.revision + 1,
      updatedAt: pausedAt.toISOString()
    };
    return this.saveTransition(next, pausedAt);
  }

  async resume(now = this.now(), expected) {
    const current = this.requireActiveFocus();
    this.assertExpected(current, expected);
    if (current.status !== "paused" || !current.pausedAt) {
      throw new Error("Focus session is not paused");
    }
    const resumedAt = normalizeNow(now);
    const pauseStartedAt = Date.parse(current.pausedAt);
    const pauseSeconds = Number.isFinite(pauseStartedAt)
      ? Math.max(0, Math.round((resumedAt.getTime() - pauseStartedAt) / 1000))
      : 0;
    const next = {
      ...current,
      status: "running",
      pausedAt: null,
      pausedSeconds: current.pausedSeconds + pauseSeconds,
      revision: current.revision + 1,
      updatedAt: resumedAt.toISOString()
    };
    return this.saveTransition(next, resumedAt);
  }

  async bindTask(task, expected, askCredit) {
    const current = this.requireActiveFocus();
    this.assertExpected(current, expected);
    const taskId = task?.id || null;
    if (current.taskId === taskId) return;
    const selectedAt = this.now();
    const allocations = [...(current.allocations || [])];
    // Closed segments use active seconds, so a pause or reload never opens a new segment.
    const seconds = remainingSegmentSeconds(current, selectedAt);
    let credit = false;
    if (!current.taskId && taskId) {
      credit = await askCredit(task.title, formatSeconds(seconds));
      if (typeof credit !== "boolean" || this.activeFocus !== current || this.destroyed) return;
    }
    if (!credit && seconds > 0) {
      allocations.push({ taskId: current.taskId, taskTitle: current.taskTitle, seconds });
    }
    const now = this.now();
    if (current.mode === "pomodoro" && current.status === "running" && isPomodoroComplete(current, now)) {
      await this.tick(now);
      return;
    }
    return this.saveTransition({
      ...current, allocations, taskId, taskTitle: task?.title || "自由专注",
      revision: current.revision + 1, updatedAt: isoNow(now)
    }, now);
  }

  async saveTransition(next, now, session = null) {
    if (this.saving) throw new Error("Focus timer is updating");
    this.saving = true;
    try {
      const previous = this.activeFocus;
      if (session) await this.recordSession(session);
      await this.persistActiveFocus(next, session);
      this.activeFocus = next;
      this.notify(now, session?.completed ? previous : null);
      return this.snapshot(now);
    } finally {
      this.saving = false;
    }
  }

  async end(completed, now = this.now(), expected) {
    const current = this.requireActiveFocus();
    this.assertExpected(current, expected);
    const endedAt = normalizeNow(now);
    const session = {
      mode: current.mode,
      taskId: current.taskId,
      startedAt: current.startedAt,
      endedAt: endedAt.toISOString(),
      plannedMinutes: Math.max(1, Math.round(current.plannedSeconds / 60)),
      actualMinutes: Math.max(1, Math.round(activeSeconds(current, endedAt) / 60)),
      completed: Boolean(completed)
    };
    // Habit names have no corresponding task file. Keep the title in the existing segment format.
    if (current.allocations?.length || current.taskId?.startsWith("habit:")) {
      session.allocations = [...(current.allocations || [])];
      const seconds = remainingSegmentSeconds(current, endedAt);
      if (seconds > 0) session.allocations.push({ taskId: current.taskId, taskTitle: current.taskTitle, seconds });
    }
    await this.saveTransition(null, endedAt, session);
    return session;
  }

  async tick(now = this.now()) {
    if (!this.activeFocus || this.activeFocus.status !== "running" || this.activeFocus.mode !== "pomodoro") {
      return this.snapshot(now);
    }
    if (!isPomodoroComplete(this.activeFocus, now)) {
      return this.snapshot(now);
    }
    if (!this.inFlightEnd) {
      const due = Date.parse(this.activeFocus.startedAt) +
        (this.activeFocus.plannedSeconds + this.activeFocus.pausedSeconds) * 1000;
      this.inFlightEnd = this.end(true, new Date(due), {
        sessionId: this.activeFocus.sessionId,
        revision: this.activeFocus.revision
      }).finally(() => {
        this.inFlightEnd = null;
      });
    }
    await this.inFlightEnd;
    return this.snapshot(now);
  }

  destroy() {
    this.destroyed = true;
    this.listeners.clear();
  }

  requireActiveFocus() {
    if (!this.activeFocus) {
      throw new Error("No active focus session");
    }
    return this.activeFocus;
  }

  assertExpected(current, expected) {
    if (!expected) {
      return;
    }
    if (expected.sessionId && expected.sessionId !== current.sessionId) {
      throw new Error("Stale focus session");
    }
    if (Number.isInteger(expected.revision) && expected.revision !== current.revision) {
      throw new Error("Stale focus revision");
    }
  }

  notify(now = this.now(), completedFocus = null) {
    if (this.destroyed) {
      return;
    }
    const snapshot = this.snapshot(now);
    for (const listener of this.listeners) {
      listener(snapshot, completedFocus);
    }
  }
}

module.exports = {
  FocusTimerController,
  activeSeconds,
  displaySeconds,
  formatSeconds,
  isPomodoroComplete
};
