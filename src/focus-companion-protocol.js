const PROTOCOL_VERSION = 1;
const COMPANION_PORT = 47321;
const ERROR_CODES = Object.freeze([
  "unauthorized",
  "unsupported_protocol",
  "invalid_message",
  "no_active_session",
  "session_mismatch",
  "revision_mismatch",
  "invalid_transition",
  "persistence_failed"
]);

const MESSAGE_TYPES = new Set([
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
]);

const REQUEST_ID_REQUIRED_TYPES = new Set([
  "hello",
  "request-state",
  "pause",
  "resume",
  "end",
  "open-dailyflow",
  "request-settings",
  "set-autostart",
  "autostart-status",
  "command-result"
]);

function createEnvelope(type, payload = {}, requestId) {
  const message = {
    protocolVersion: PROTOCOL_VERSION,
    type,
    payload: payload && typeof payload === "object" ? payload : {}
  };
  if (requestId !== undefined) {
    message.requestId = requestId;
  }
  return message;
}

function parseMessage(raw) {
  let message;
  try {
    message = JSON.parse(raw);
  } catch {
    return invalid("Message must be valid JSON.");
  }

  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return invalid("Message must be an object.");
  }

  if (message.protocolVersion !== PROTOCOL_VERSION) {
    return {
      ok: false,
      error: {
        code: "unsupported_protocol",
        message: "Unsupported protocol version."
      }
    };
  }

  if (!MESSAGE_TYPES.has(message.type)) {
    return invalid("Message type is not supported.");
  }

  if (REQUEST_ID_REQUIRED_TYPES.has(message.type)) {
    if (typeof message.requestId !== "string" || !message.requestId.trim()) {
      return invalid("Message type requires a requestId.");
    }
  } else if (Object.hasOwn(message, "requestId") && typeof message.requestId !== "string") {
    return invalid("requestId must be a string when present.");
  }

  if (!Object.hasOwn(message, "payload")) {
    message.payload = {};
  } else if (!message.payload || typeof message.payload !== "object" || Array.isArray(message.payload)) {
    return invalid("payload must be an object.");
  }

  return {
    ok: true,
    message: {
      protocolVersion: PROTOCOL_VERSION,
      type: message.type,
      ...(Object.hasOwn(message, "requestId") ? { requestId: message.requestId } : {}),
      payload: message.payload
    }
  };
}

function validateExpectedState(activeFocus, expected) {
  if (!activeFocus) {
    return {
      ok: false,
      error: {
        code: "no_active_session",
        message: "No focus session is active."
      }
    };
  }

  if (!expected || typeof expected !== "object") {
    return { ok: true };
  }

  if (typeof expected.sessionId === "string" && expected.sessionId && expected.sessionId !== activeFocus.sessionId) {
    return {
      ok: false,
      error: {
        code: "session_mismatch",
        message: "Command targeted a different focus session."
      }
    };
  }

  if (Number.isInteger(expected.revision) && expected.revision !== activeFocus.revision) {
    return {
      ok: false,
      error: {
        code: "revision_mismatch",
        message: "Command revision is stale."
      }
    };
  }

  return { ok: true };
}

function reconnectDelay(attempt) {
  if (attempt <= 0) {
    return 1000;
  }
  if (attempt === 1) {
    return 2000;
  }
  if (attempt === 2) {
    return 5000;
  }
  if (attempt === 3) {
    return 10000;
  }
  return 30000;
}

function invalid(message) {
  return {
    ok: false,
    error: {
      code: "invalid_message",
      message
    }
  };
}

module.exports = {
  PROTOCOL_VERSION,
  COMPANION_PORT,
  ERROR_CODES,
  createEnvelope,
  parseMessage,
  validateExpectedState,
  reconnectDelay
};
