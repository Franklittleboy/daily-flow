// A day carries only its latest absolute progress, subsequent increments and
// the latest edit of each journal field. Copies can arrive in any order.
const fields = ["note", "mood"];
const round = number => Number(number.toFixed(6));
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0);
const later = (a, b) => !b || compare(a, b) > 0;
const validStamp = at => Array.isArray(at) && at.length === 3 &&
  Number.isSafeInteger(at[0]) && at[0] >= 0 && Number.isSafeInteger(at[1]) && at[1] >= 0 &&
  typeof at[2] === "string" && (at[2] === "" ? at[0] === 0 : /^[a-f0-9-]{36}$/.test(at[2]));
const positive = n => Number.isFinite(n) && n > 0;

function validateMerge(state, value, validateDay) {
  if (state === undefined) return;
  if (!state || !Array.isArray(state.adds) ||
      state.adds.some(a => !validStamp(a?.at) || !positive(a.amount) || !positive(a.goal)) ||
      fields.some(k => state[k] !== undefined && !validStamp(state[k]))) {
    throw Error("习惯增量记录格式错误");
  }
  if (state.base !== undefined) {
    if (!validStamp(state.base?.at)) throw Error("习惯完成量版本错误");
    validateDay(state.base);
  }
  let last = state.base?.at;
  for (const add of state.adds) {
    if (!later(add.at, last)) throw Error("习惯打卡顺序错误");
    last = add.at;
  }
  const result = materialize(state, value);
  if (value.amount !== result.amount || value.status !== result.status ||
      fields.some(k => value[k] !== undefined && !state[k])) throw Error("习惯增量和当天记录不一致");
}

function absolute(value, at) {
  const base = { at };
  if (value.status !== undefined) base.status = value.status;
  if (value.amount !== undefined) base.amount = value.amount;
  return base;
}

function materialize(state, journal) {
  const value = {};
  const base = state.base;
  if (base?.amount !== undefined) value.amount = base.amount;
  if (base?.status !== undefined) value.status = base.status;
  for (const add of state.adds) {
    value.amount = round((value.amount || 0) + add.amount);
    value.status = value.amount >= add.goal ? "done" : "partial";
  }
  for (const k of fields) if (journal[k] !== undefined) value[k] = journal[k];
  return value;
}

function mergeDay(sources, key) {
  if (!sources) return;
  let legacy, legacyPath, revision = 0, hasMerge = false;
  const state = { adds: [] }, journal = {}, adds = new Map();
  for (const [path, data] of sources) {
    const entry = data.entries[key];
    if (!entry) continue;
    revision = Math.max(revision, entry.revision);
    const other = entry.merge;
    if (!other) {
      // Old totals may already include another device. Never add them together.
      if (!legacy || entry.revision > legacy.revision || (entry.revision === legacy.revision &&
          (entry.time > legacy.time || (entry.time === legacy.time && path > legacyPath)))) {
        legacy = entry;
        legacyPath = path;
      }
      continue;
    }
    hasMerge = true;
    if (other.base && later(other.base.at, state.base?.at)) state.base = other.base;
    for (const add of other.adds) {
      const id = add.at.join("/");
      const prior = adds.get(id);
      if (prior && (prior.amount !== add.amount || prior.goal !== add.goal)) throw Error("习惯打卡编号冲突");
      adds.set(id, add);
    }
    for (const k of fields) {
      if (!other[k] || !later(other[k], state[k])) continue;
      state[k] = other[k];
      journal[k] = entry.value[k];
    }
  }
  if (!hasMerge) return legacy;
  state.adds = [...adds.values()].filter(add => later(add.at, state.base?.at)).sort((a, b) => compare(a.at, b.at));
  return { revision, value: materialize(state, journal), merge: state };
}

function newEntry(current, previous, next, habit, action, writer) {
  const state = current?.merge || { adds: [] };
  if (!current?.merge && previous) {
    const seed = [current?.time || 0, current?.revision || 0, current ? writer : ""];
    state.base = absolute(previous, seed);
    for (const k of fields) if (previous[k] !== undefined) state[k] = seed;
  }
  // Advance the logical part for rapid taps and causally later edits on a slow clock.
  const time = Date.now();
  let at = [time, 0, writer];
  for (const stamp of [state.base?.at, state.adds.at(-1)?.at, state.note, state.mood]) {
    if (stamp && (stamp[0] > at[0] || (stamp[0] === at[0] && stamp[1] >= at[1]))) {
      at = [stamp[0], stamp[1] + 1, writer];
    }
  }
  const incremental = action === "manual" || (["auto", "manual"].includes(habit.mode) &&
    (action === "add" || (!action && next.amount > (previous?.amount || 0))));
  if (incremental) {
    const amount = round(next.amount - (previous?.amount || 0));
    if (!positive(amount)) throw Error("请输入大于零的完成量");
    state.adds.push({ at, amount, goal: habit.goal });
  } else if (action !== "journal" && (action || next.status !== previous?.status || next.amount !== previous?.amount)) {
    state.base = absolute(next, at);
    state.adds = [];
  }
  for (const k of fields) if (previous?.[k] !== next[k]) state[k] = at;
  return { revision: (current?.revision || 0) + 1, time, value: materialize(state, next), merge: state };
}

module.exports = { mergeDay, newEntry, validateMerge };
