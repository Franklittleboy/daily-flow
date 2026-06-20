const {
  COMPANION_PORT,
  createEnvelope,
  parseMessage,
  reconnectDelay,
  validateExpectedState
} = require("./focus-companion-protocol");

class FocusCompanionBridge {
  constructor(options = {}) {
    this.controller = options.controller;
    this.token = options.token || "";
    this.pluginVersion = options.pluginVersion || "";
    this.WebSocketImpl = options.WebSocketImpl;
    this.openExternal = options.openExternal || (async () => {});
    this.activateFocusView = options.activateFocusView || (async () => {});
    this.setTimeoutImpl = options.setTimeoutImpl || setTimeout;
    this.clearTimeoutImpl = options.clearTimeoutImpl || clearTimeout;
    this.onStatus = options.onStatus || (() => {});
    this.socket = null;
    this.connected = false;
    this.connecting = false;
    this.destroyed = false;
    this.retryAttempt = 0;
    this.retryHandle = null;
    this.lastLaunchSessionId = null;
    this.unsubscribe = this.controller?.subscribe?.((snapshot) => {
      if (this.connected) {
        this.sendState(snapshot);
      }
    }) || null;
  }

  connect() {
    if (this.destroyed || this.connecting || this.socket) {
      return;
    }
    this.connecting = true;
    const socket = new this.WebSocketImpl(`ws://127.0.0.1:${COMPANION_PORT}`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      this.connecting = false;
      this.connected = true;
      this.retryAttempt = 0;
      this.onStatus("connected");
      socket.send(JSON.stringify(createEnvelope("hello", {
        token: this.token,
        pluginVersion: this.pluginVersion
      }, "hello")));
      this.sendState(this.controller.snapshot());
    });
    socket.addEventListener("message", (event) => {
      this.handleMessage(event.data).catch(() => {});
    });
    socket.addEventListener("error", () => {
      this.onStatus("disconnected");
    });
    socket.addEventListener("close", () => {
      const currentSocket = this.socket;
      if (currentSocket === socket) {
        this.socket = null;
      }
      this.connecting = false;
      this.connected = false;
      this.onStatus("disconnected");
      if (!this.destroyed) {
        this.scheduleReconnect();
      }
    });
  }

  disconnect() {
    this.clearReconnect();
    if (this.socket) {
      this.socket.close();
      this.socket = null;
    }
    this.connecting = false;
    this.connected = false;
    this.onStatus("disconnected");
  }

  async launchForFocus(sessionId) {
    if (!sessionId || this.lastLaunchSessionId === sessionId) {
      return;
    }
    this.lastLaunchSessionId = sessionId;
    await this.openExternal("dailyflow-companion://show");
  }

  requestSettings() {
    this.send("request-settings", {}, "request-settings");
  }

  setLaunchAtLogin(enabled) {
    this.send("set-autostart", { enabled: Boolean(enabled) }, "set-autostart");
  }

  destroy() {
    this.destroyed = true;
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
    this.disconnect();
  }

  clearReconnect() {
    if (this.retryHandle) {
      this.clearTimeoutImpl(this.retryHandle);
      this.retryHandle = null;
    }
  }

  scheduleReconnect() {
    this.clearReconnect();
    const delay = reconnectDelay(this.retryAttempt);
    this.retryHandle = this.setTimeoutImpl(() => {
      this.retryHandle = null;
      this.connect();
    }, delay);
    this.retryAttempt += 1;
  }

  send(type, payload = {}, requestId) {
    if (!this.socket || !this.connected) {
      return;
    }
    this.socket.send(JSON.stringify(createEnvelope(type, payload, requestId)));
  }

  sendState(snapshot = this.controller.snapshot()) {
    this.send("state", { snapshot });
  }

  async handleMessage(raw) {
    const parsed = parseMessage(raw);
    if (!parsed.ok) {
      return;
    }
    const { message } = parsed;
    if (message.type === "pause") {
      await this.runControllerCommand(message, () => this.controller.pause(undefined, message.payload));
      return;
    }
    if (message.type === "resume") {
      await this.runControllerCommand(message, () => this.controller.resume(undefined, message.payload));
      return;
    }
    if (message.type === "end") {
      await this.runControllerCommand(message, () => this.controller.end(Boolean(message.payload.completed), undefined, {
        sessionId: message.payload.sessionId,
        revision: message.payload.revision
      }));
      return;
    }
    if (message.type === "open-dailyflow") {
      await this.activateFocusView();
    }
  }

  async runControllerCommand(message, action) {
    const snapshot = this.controller.snapshot();
    const validation = validateExpectedState(snapshot.activeFocus, message.payload);
    if (!validation.ok) {
      this.send("command-result", { ok: false, error: validation.error }, message.requestId);
      this.sendState(snapshot);
      return;
    }
    try {
      await action();
      this.send("command-result", { ok: true }, message.requestId);
      this.sendState(this.controller.snapshot());
    } catch (error) {
      this.send("command-result", {
        ok: false,
        error: {
          code: "invalid_transition",
          message: error?.message || "Command failed."
        }
      }, message.requestId);
      this.sendState(this.controller.snapshot());
    }
  }
}

module.exports = {
  FocusCompanionBridge
};
