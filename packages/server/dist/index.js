"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/index.ts
var index_exports = {};
__export(index_exports, {
  PayStreamServer: () => PayStreamServer
});
module.exports = __toCommonJS(index_exports);

// src/PayStreamServer.ts
var import_ws = require("ws");
var import_eventemitter3 = require("eventemitter3");
var import_core = require("@paystream/core");
var PayStreamServer = class extends import_eventemitter3.EventEmitter {
  config;
  logger;
  wss = null;
  // State
  connections = /* @__PURE__ */ new Map();
  sessions = /* @__PURE__ */ new Map();
  // Components
  channel = null;
  x402 = null;
  // Metrics
  metrics = {
    activeSessions: 0,
    totalSessions: 0,
    totalRevenue: "0",
    revenueByCurrency: { USDC: "0", USDT: "0", DAI: "0", ETH: "0", WETH: "0" },
    averageSessionDuration: 0,
    messagesPerSecond: 0,
    paymentsProcessed: 0,
    failedPayments: 0
  };
  startTime = 0;
  constructor(config) {
    super();
    this.config = {
      sessionTimeout: 3600,
      gracePeriod: 60,
      maxConnections: 1e3,
      ...config
    };
    this.logger = config.logger || console;
    if (config.facilitatorUrl) {
      this.x402 = new import_core.X402Handler({
        facilitatorUrl: config.facilitatorUrl,
        recipient: config.recipient,
        networks: config.networks,
        currencies: [config.pricing.currency],
        logger: this.logger
      });
    }
  }
  // ==========================================================================
  // Lifecycle
  // ==========================================================================
  async start() {
    this.logger.info("Starting PayStream Server...");
    this.startTime = Date.now();
    if (this.config.clearNodeUrl) {
    }
    this.wss = new import_ws.WebSocketServer({
      port: this.config.port,
      server: this.config.server,
      clientTracking: true
    });
    this.wss.on("listening", () => {
      this.logger.info(`PayStream Server listening on port ${this.config.port}`);
      this.emit("listening", this.config.port || 0);
    });
    this.wss.on("connection", (ws, req) => {
      this.handleConnection(ws, req);
    });
    this.wss.on("error", (error) => {
      this.logger.error("WebSocket Server error:", error);
      this.emit("error", error);
    });
  }
  stop() {
    this.logger.info("Stopping PayStream Server...");
    for (const conn of this.connections.values()) {
      conn.close(1001, "Server shutting down");
    }
    this.wss?.close();
    this.wss = null;
  }
  // ==========================================================================
  // Connection Handling
  // ==========================================================================
  handleConnection(ws, req) {
    if (this.connections.size >= (this.config.maxConnections || 1e3)) {
      ws.close(1008, "Max connections reached");
      return;
    }
    const connectionId = this.generateId();
    const remoteAddress = req.socket.remoteAddress || "unknown";
    this.logger.info(`New connection: ${connectionId} from ${remoteAddress}`);
    const paymentGate = new import_core.PaymentGate({
      pricing: this.config.pricing,
      recipient: this.config.recipient,
      networks: this.config.networks,
      lowBalanceThreshold: "0",
      // Server doesn't track low balance warnings
      gracePeriod: this.config.gracePeriod,
      facilitatorUrl: this.config.facilitatorUrl,
      logger: this.logger
    });
    const connection = {
      id: connectionId,
      ws,
      remoteAddress,
      paymentGate,
      state: "awaiting_payment",
      send: (data) => {
        if (!connection.sessionId && !connection.paymentGate.getBalance()) {
        }
        const size = typeof data === "string" ? data.length : JSON.stringify(data).length;
        const result = paymentGate.recordMessage(size);
        if (result.needsPayment) {
          this.sendControl(ws, "STREAM_PAUSE", { reason: "payment_required" });
          const details = paymentGate.requestPayment("balance_low");
          this.sendPayment(ws, "PAYMENT_REQUIRED", { details });
          connection.state = "paused";
        }
        this.sendData(ws, data);
      },
      close: (code = 1e3, reason = "Normal closure") => {
        ws.close(code, reason);
      }
    };
    this.connections.set(connectionId, connection);
    this.metrics.totalSessions++;
    this.metrics.activeSessions++;
    this.setupConnectionEvents(connection, ws, paymentGate);
    this.logger.info(`PayStreamServer Debug: Rate is '${this.config.pricing.rate}' (Type: ${typeof this.config.pricing.rate})`);
    if (String(this.config.pricing.rate).trim() !== "0") {
      const details = paymentGate.requestPayment("initial_payment");
      this.sendPayment(ws, "PAYMENT_REQUIRED", { details });
    }
    this.emit("connection", connection);
  }
  setupConnectionEvents(conn, ws, gate) {
    ws.on("message", (data) => {
      this.handleMessage(conn, data);
    });
    ws.on("close", (code, reason) => {
      this.handleClose(conn, code, reason.toString());
    });
    ws.on("error", (error) => {
      this.logger.error(`Connection error ${conn.id}:`, error);
    });
    gate.on("payment:verified", (requestId, amount) => {
      this.logger.info(`Payment verified for ${conn.id}: ${amount}`);
      this.recordRevenue(amount, this.config.pricing.currency);
      this.metrics.paymentsProcessed++;
      this.sendPayment(ws, "PAYMENT_VERIFIED", { requestId, amount });
      this.emit("payment:received", conn, amount);
      if (conn.state === "paused" || conn.state === "awaiting_payment") {
        conn.state = "active";
        this.sendControl(ws, "STREAM_RESUME", {});
        if (!conn.sessionId) {
          const sessionId = this.generateSessionId();
          conn.sessionId = sessionId;
          this.sessions.set(sessionId, conn);
          this.sendControl(ws, "SESSION_START", {
            appSessionId: sessionId,
            pricing: this.config.pricing
          });
          this.emit("session:start", conn, sessionId);
        }
      }
    });
    gate.on("payment:failed", (requestId, reason) => {
      this.logger.warn(`Payment failed for ${conn.id}: ${reason}`);
      this.metrics.failedPayments++;
      this.sendPayment(ws, "PAYMENT_FAILED", { requestId, reason });
    });
    gate.on("balance:depleted", () => {
      if (conn.state !== "paused") {
        conn.state = "paused";
        this.sendControl(ws, "STREAM_PAUSE", { reason: "balance_depleted" });
      }
    });
    gate.start("0");
  }
  // ==========================================================================
  // Message Handling
  // ==========================================================================
  handleMessage(conn, data) {
    try {
      const message = JSON.parse(data.toString());
      switch (message.type) {
        case "PAYMENT":
          this.handlePaymentMessage(conn, message);
          break;
        case "CONTROL":
          this.handleControlMessage(conn, message);
          break;
        case "DATA":
          this.emit("message", conn, message.payload.data);
          break;
        case "PING":
          this.sendRaw(conn.ws, {
            type: "PONG",
            id: "pong_" + Date.now(),
            timestamp: Date.now(),
            payload: { action: "pong", data: {} }
          });
          break;
      }
    } catch (error) {
      this.logger.error("Failed to parse message:", error);
    }
  }
  handlePaymentMessage(conn, message) {
    const { action, data } = message.payload;
    if (action === "PAYMENT_SIGNATURE") {
      const { payload } = data;
      conn.paymentGate.processPayment(payload).catch((err) => {
        this.logger.error("Error processing payment:", err);
      });
    }
  }
  handleControlMessage(conn, message) {
  }
  handleClose(conn, code, reason) {
    this.logger.info(`Connection closed ${conn.id}: ${code} ${reason}`);
    conn.paymentGate.stop();
    this.connections.delete(conn.id);
    if (conn.sessionId) {
      this.sessions.delete(conn.sessionId);
    }
    this.metrics.activeSessions--;
    const duration = conn.paymentGate.getSessionDuration();
    const totalSessions = this.metrics.totalSessions;
    const currentAvg = this.metrics.averageSessionDuration;
    this.metrics.averageSessionDuration = (currentAvg * (totalSessions - 1) + duration) / totalSessions;
    this.emit("disconnection", conn, code, reason);
  }
  // ==========================================================================
  // Sending Helpers
  // ==========================================================================
  sendData(ws, data) {
    this.sendRaw(ws, {
      type: "DATA",
      id: this.generateId(),
      timestamp: Date.now(),
      payload: { action: "message", data }
    });
  }
  sendControl(ws, action, data) {
    this.sendRaw(ws, {
      type: "CONTROL",
      id: this.generateId(),
      timestamp: Date.now(),
      payload: { action, data }
    });
  }
  sendPayment(ws, action, data) {
    this.sendRaw(ws, {
      type: "PAYMENT",
      id: this.generateId(),
      timestamp: Date.now(),
      payload: { action, data }
    });
  }
  sendRaw(ws, message) {
    if (ws.readyState === import_ws.WebSocket.OPEN) {
      ws.send(JSON.stringify(message));
    }
  }
  // ==========================================================================
  // Metrics & Utils
  // ==========================================================================
  recordRevenue(amount, currency) {
    this.metrics.totalRevenue = (BigInt(this.metrics.totalRevenue) + BigInt(amount)).toString();
    const current = this.metrics.revenueByCurrency[currency] || "0";
    this.metrics.revenueByCurrency[currency] = (BigInt(current) + BigInt(amount)).toString();
  }
  generateId() {
    return Math.random().toString(36).substring(2, 10);
  }
  generateSessionId() {
    return `0x${Array(64).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join("")}`;
  }
};
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PayStreamServer
});
