const assert = require("node:assert/strict");
const test = require("node:test");

const {
  PROTOCOL_VERSION,
  COMPANION_PORT,
  ERROR_CODES,
  createEnvelope,
  parseMessage,
  validateExpectedState,
  reconnectDelay
} = require("./focus-companion-protocol");

test("parseMessage accepts valid command envelopes", () => {
  assert.deepEqual(parseMessage(JSON.stringify({
    protocolVersion: 1,
    type: "pause",
    requestId: "request-1",
    payload: { sessionId: "focus-active-1", revision: 3 }
  })), {
    ok: true,
    message: {
      protocolVersion: 1,
      type: "pause",
      requestId: "request-1",
      payload: { sessionId: "focus-active-1", revision: 3 }
    }
  });

  assert.deepEqual(parseMessage(JSON.stringify(createEnvelope("show-widget", { visible: true }))), {
    ok: true,
    message: {
      protocolVersion: 1,
      type: "show-widget",
      payload: { visible: true }
    }
  });
});

test("parseMessage rejects malformed JSON and unsupported protocol versions", () => {
  assert.deepEqual(parseMessage("{"), {
    ok: false,
    error: { code: "invalid_message", message: "Message must be valid JSON." }
  });

  assert.deepEqual(parseMessage(JSON.stringify({
    protocolVersion: 2,
    type: "pause",
    requestId: "request-1",
    payload: { sessionId: "focus-active-1", revision: 3 }
  })), {
    ok: false,
    error: { code: "unsupported_protocol", message: "Unsupported protocol version." }
  });
});

test("parseMessage rejects missing request ids for command messages", () => {
  assert.deepEqual(parseMessage(JSON.stringify({
    protocolVersion: 1,
    type: "resume",
    payload: { sessionId: "focus-active-1", revision: 3 }
  })), {
    ok: false,
    error: { code: "invalid_message", message: "Message type requires a requestId." }
  });
});

test("parseMessage accepts the full protocol surface", () => {
  const commandTypes = [
    "hello",
    "request-state",
    "state",
    "pause",
    "resume",
    "end",
    "open-dailyflow",
    "request-settings",
    "set-autostart",
    "autostart-status",
    "show-widget",
    "command-result"
  ];

  for (const type of commandTypes) {
    const parsed = parseMessage(JSON.stringify(createEnvelope(type, {}, type === "state" ? undefined : "request-1")));
    assert.equal(parsed.ok, true, type);
    assert.equal(parsed.message.type, type);
  }
});

test("validateExpectedState reports stale session and revision mismatches", () => {
  const activeFocus = { sessionId: "focus-active-1", revision: 3 };

  assert.deepEqual(validateExpectedState(activeFocus, {
    sessionId: "focus-active-1",
    revision: 3
  }), { ok: true });

  assert.deepEqual(validateExpectedState(activeFocus, {
    sessionId: "other",
    revision: 3
  }), {
    ok: false,
    error: { code: "session_mismatch", message: "Command targeted a different focus session." }
  });

  assert.deepEqual(validateExpectedState(activeFocus, {
    sessionId: "focus-active-1",
    revision: 4
  }), {
    ok: false,
    error: { code: "revision_mismatch", message: "Command revision is stale." }
  });
});

test("validateExpectedState reports no active session without throwing", () => {
  assert.deepEqual(validateExpectedState(null, {
    sessionId: "focus-active-1",
    revision: 1
  }), {
    ok: false,
    error: { code: "no_active_session", message: "No focus session is active." }
  });
});

test("protocol constants and reconnect delays stay stable", () => {
  assert.equal(PROTOCOL_VERSION, 1);
  assert.equal(COMPANION_PORT, 47321);
  assert.deepEqual(ERROR_CODES, Object.freeze([
    "unauthorized",
    "unsupported_protocol",
    "invalid_message",
    "no_active_session",
    "session_mismatch",
    "revision_mismatch",
    "invalid_transition",
    "persistence_failed"
  ]));
  assert.equal(reconnectDelay(0), 1000);
  assert.equal(reconnectDelay(1), 2000);
  assert.equal(reconnectDelay(2), 5000);
  assert.equal(reconnectDelay(3), 10000);
  assert.equal(reconnectDelay(4), 30000);
  assert.equal(reconnectDelay(9), 30000);
});
