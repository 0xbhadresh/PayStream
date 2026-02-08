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
  DEFAULT_TIMEOUTS: () => DEFAULT_TIMEOUTS,
  NitroliteChannel: () => NitroliteChannel,
  PayStreamSocket: () => PayStreamSocket,
  PaymentGate: () => PaymentGate,
  VERSION: () => VERSION,
  X402Handler: () => X402Handler,
  resolveENSAddress: () => resolveENSAddress,
  resolveENSName: () => resolveENSName
});
module.exports = __toCommonJS(index_exports);

// src/types/index.ts
var DEFAULT_TIMEOUTS = {
  connection: 1e4,
  authentication: 3e4,
  payment: 6e4,
  request: 1e4,
  heartbeat: 3e4
};

// src/channel/NitroliteChannel.ts
var import_eventemitter3 = require("eventemitter3");
var import_nitrolite = require("@erc7824/nitrolite");
var NitroliteChannel = class extends import_eventemitter3.EventEmitter {
  ws = null;
  config;
  signer;
  logger;
  isConnected = false;
  isAuthenticated = false;
  jwtToken = null;
  channelState = null;
  sessions = /* @__PURE__ */ new Map();
  reconnectAttempts = 0;
  maxReconnectAttempts = 5;
  reconnectInterval = 3e3;
  pendingRequests = /* @__PURE__ */ new Map();
  requestCounter = 0;
  constructor(config, signer, logger) {
    super();
    this.config = config;
    this.signer = signer;
    this.logger = logger || console;
  }
  // ==========================================================================
  // Connection Management
  // ==========================================================================
  async connect() {
    return new Promise((resolve, reject) => {
      try {
        this.logger.info(`Connecting to ClearNode: ${this.config.clearNodeUrl}`);
        this.ws = new WebSocket(this.config.clearNodeUrl);
        const connectionTimeout = setTimeout(() => {
          reject(new Error("Connection timeout"));
          this.ws?.close();
        }, 1e4);
        this.ws.onopen = () => {
          clearTimeout(connectionTimeout);
          this.isConnected = true;
          this.reconnectAttempts = 0;
          this.logger.info("WebSocket connection established");
          this.emit("connected");
          this.sendAuthRequest().then(() => resolve()).catch(reject);
        };
        this.ws.onmessage = (event) => {
          this.handleMessage(event.data);
        };
        this.ws.onerror = (error) => {
          this.logger.error("WebSocket error:", error);
          this.emit("error", new Error("WebSocket error"));
        };
        this.ws.onclose = (event) => {
          this.isConnected = false;
          this.isAuthenticated = false;
          this.logger.info(`WebSocket closed: ${event.code} ${event.reason}`);
          this.emit("disconnected", event.reason || "Connection closed");
          if (event.code !== 1e3) {
            this.attemptReconnect();
          }
        };
      } catch (error) {
        reject(error);
      }
    });
  }
  disconnect() {
    if (this.ws) {
      this.ws.close(1e3, "User initiated disconnect");
      this.ws = null;
    }
    this.isConnected = false;
    this.isAuthenticated = false;
  }
  attemptReconnect() {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      this.logger.error("Maximum reconnection attempts reached");
      this.emit("error", new Error("Max reconnection attempts exceeded"));
      return;
    }
    this.reconnectAttempts++;
    const delay = this.reconnectInterval * Math.pow(2, this.reconnectAttempts - 1);
    this.logger.info(`Reconnecting in ${delay}ms (${this.reconnectAttempts}/${this.maxReconnectAttempts})`);
    setTimeout(() => {
      this.connect().catch((err) => {
        this.logger.error("Reconnection failed:", err);
      });
    }, delay);
  }
  // ==========================================================================
  // Authentication
  // ==========================================================================
  async sendAuthRequest() {
    const expiresAt = Math.floor(Date.now() / 1e3) + 3600;
    const authRequest = {
      address: this.signer.address,
      session_key: this.signer.address,
      application: "paystream",
      expires_at: expiresAt.toString(),
      scope: "console",
      allowances: []
    };
    const message = this.createAuthRequestMessage(authRequest);
    this.send(message);
  }
  createAuthRequestMessage(request) {
    const rpcRequest = import_nitrolite.NitroliteRPC.createRequest(
      this.nextRequestId(),
      "auth_request",
      [request],
      Date.now()
    );
    return JSON.stringify(rpcRequest);
  }
  async handleAuthChallenge(challenge) {
    this.logger.info("Handling auth challenge");
    this.emit("auth:challenge", challenge);
    try {
      const domain = {
        name: "PayStream",
        version: "1"
      };
      const types = {
        Challenge: [
          { name: "challenge", type: "string" },
          { name: "timestamp", type: "uint256" }
        ]
      };
      const message = {
        challenge,
        timestamp: BigInt(Date.now())
      };
      const signature = await this.signer.signTypedData(domain, types, message);
      const verifyMessage = import_nitrolite.NitroliteRPC.createRequest(
        this.nextRequestId(),
        "auth_verify",
        [{ challenge, signature }],
        Date.now()
      );
      this.send(JSON.stringify(verifyMessage));
    } catch (error) {
      this.logger.error("Failed to sign challenge:", error);
      this.emit("error", error);
    }
  }
  // ==========================================================================
  // Message Handling
  // ==========================================================================
  handleMessage(data) {
    try {
      const message = JSON.parse(data);
      if (message.res) {
        const [requestId, method, params, timestamp] = message.res;
        this.handleResponse(requestId, method, params);
        this.emit("message", method, params);
      }
      if (message.req) {
        const [requestId, method, params, timestamp] = message.req;
        this.handleRequest(method, params);
        this.emit("message", method, params);
      }
    } catch (error) {
      this.logger.error("Failed to parse message:", error);
    }
  }
  handleResponse(requestId, method, params) {
    const pending = this.pendingRequests.get(requestId);
    if (pending) {
      clearTimeout(pending.timeout);
      this.pendingRequests.delete(requestId);
      pending.resolve(params);
    }
    switch (method) {
      case "auth_challenge":
        this.handleAuthChallenge(params[0]?.challenge);
        break;
      case "auth_verify":
        if (params[0]?.success) {
          this.isAuthenticated = true;
          this.jwtToken = params[0]?.jwtToken;
          this.logger.info("Authentication successful");
          this.emit("authenticated", this.jwtToken);
        } else {
          this.emit("error", new Error("Authentication failed"));
        }
        break;
      case "create_app_session":
        this.handleSessionCreated(params[0]);
        break;
      case "close_app_session":
        this.handleSessionClosed(params[0]?.app_session_id);
        break;
      case "get_channel":
        this.handleChannelUpdate(params[0]);
        break;
    }
  }
  handleRequest(method, params) {
    switch (method) {
      case "payment_request":
        break;
      case "state_update":
        break;
    }
  }
  // ==========================================================================
  // Application Sessions
  // ==========================================================================
  async createAppSession(counterparty, amount, asset = "USDC") {
    if (!this.isAuthenticated) {
      throw new Error("Not authenticated");
    }
    const definition = {
      protocol: "nitroliterpc",
      participants: [this.signer.address, counterparty],
      weights: [100, 0],
      quorum: 100,
      challenge: 0,
      nonce: Date.now()
    };
    const allocations = [
      {
        participant: this.signer.address,
        asset,
        amount
      },
      {
        participant: counterparty,
        asset,
        amount: "0"
      }
    ];
    const requestId = this.nextRequestId();
    const message = import_nitrolite.NitroliteRPC.createRequest(
      requestId,
      "create_app_session",
      [{ definition, allocations }],
      Date.now()
    );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Session creation timeout"));
      }, 3e4);
      this.pendingRequests.set(requestId, {
        resolve: (params) => {
          const session = this.createSessionFromResponse(params[0], definition, allocations);
          resolve(session);
        },
        reject,
        timeout
      });
      this.send(JSON.stringify(message));
    });
  }
  async closeAppSession(sessionId) {
    if (!this.isAuthenticated) {
      throw new Error("Not authenticated");
    }
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    const requestId = this.nextRequestId();
    const message = import_nitrolite.NitroliteRPC.createRequest(
      requestId,
      "close_app_session",
      [{ app_session_id: sessionId, allocations: session.allocations }],
      Date.now()
    );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Session close timeout"));
      }, 3e4);
      this.pendingRequests.set(requestId, {
        resolve: () => resolve(),
        reject,
        timeout
      });
      this.send(JSON.stringify(message));
    });
  }
  getSession(sessionId) {
    return this.sessions.get(sessionId);
  }
  getAllSessions() {
    return Array.from(this.sessions.values());
  }
  // ==========================================================================
  // Channel Operations
  // ==========================================================================
  async getChannelInfo() {
    if (!this.isAuthenticated) {
      throw new Error("Not authenticated");
    }
    const requestId = this.nextRequestId();
    const message = import_nitrolite.NitroliteRPC.createRequest(
      requestId,
      "get_channel",
      [],
      Date.now()
    );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Get channel timeout"));
      }, 1e4);
      this.pendingRequests.set(requestId, {
        resolve: (params) => {
          resolve(this.channelState);
        },
        reject,
        timeout
      });
      this.send(JSON.stringify(message));
    });
  }
  // ==========================================================================
  // Payment Operations
  // ==========================================================================
  async sendPayment(sessionId, recipient, amount, asset = "USDC") {
    const session = this.sessions.get(sessionId);
    if (!session) {
      throw new Error("Session not found");
    }
    const newAllocations = session.allocations.map((alloc) => {
      if (alloc.participant === this.signer.address) {
        return {
          ...alloc,
          amount: (BigInt(alloc.amount) - BigInt(amount)).toString()
        };
      }
      if (alloc.participant === recipient) {
        return {
          ...alloc,
          amount: (BigInt(alloc.amount) + BigInt(amount)).toString()
        };
      }
      return alloc;
    });
    const requestId = this.nextRequestId();
    const message = import_nitrolite.NitroliteRPC.createRequest(
      requestId,
      "update_allocations",
      [{ app_session_id: sessionId, allocations: newAllocations }],
      Date.now()
    );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error("Payment timeout"));
      }, 1e4);
      this.pendingRequests.set(requestId, {
        resolve: () => {
          session.allocations = newAllocations;
          session.totalTransferred = (BigInt(session.totalTransferred) + BigInt(amount)).toString();
          resolve();
        },
        reject,
        timeout
      });
      this.send(JSON.stringify(message));
    });
  }
  // ==========================================================================
  // Helpers
  // ==========================================================================
  send(message) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("WebSocket not connected");
    }
    this.ws.send(message);
  }
  nextRequestId() {
    return ++this.requestCounter;
  }
  handleSessionCreated(data) {
    const session = {
      id: data.app_session_id,
      status: "open",
      createdAt: Date.now(),
      config: data.definition || {},
      allocations: data.allocations || [],
      messageCount: 0,
      totalTransferred: "0"
    };
    this.sessions.set(session.id, session);
    this.emit("session:created", session);
  }
  handleSessionClosed(sessionId) {
    this.sessions.delete(sessionId);
    this.emit("session:closed", sessionId);
  }
  handleChannelUpdate(data) {
    if (data) {
      this.channelState = {
        channelId: data.channel_id,
        status: data.status,
        participants: data.participants || [],
        allocations: data.allocations || [],
        turnNumber: BigInt(data.turn_number || 0)
      };
      this.emit("channel:update", this.channelState);
    }
  }
  createSessionFromResponse(response, definition, allocations) {
    const session = {
      id: response.app_session_id,
      status: response.status || "open",
      createdAt: Date.now(),
      config: definition,
      allocations,
      messageCount: 0,
      totalTransferred: "0"
    };
    this.sessions.set(session.id, session);
    return session;
  }
  // ==========================================================================
  // Getters
  // ==========================================================================
  get connected() {
    return this.isConnected;
  }
  get authenticated() {
    return this.isAuthenticated;
  }
  get channel() {
    return this.channelState;
  }
};

// src/payment/PaymentGate.ts
var import_eventemitter32 = require("eventemitter3");
var PaymentGate = class extends import_eventemitter32.EventEmitter {
  config;
  logger;
  // State
  currentBalance = "0";
  totalSpent = "0";
  totalReceived = "0";
  // Tracking
  paymentRequests = /* @__PURE__ */ new Map();
  usageCounter = 0;
  sessionStartTime = 0;
  // Billing
  billingTimer = null;
  gracePeriodTimer = null;
  constructor(config) {
    super();
    this.config = config;
    this.logger = config.logger || console;
    this.sessionStartTime = Date.now();
  }
  // ==========================================================================
  // Lifecycle
  // ==========================================================================
  start(initialBalance) {
    this.currentBalance = initialBalance;
    this.sessionStartTime = Date.now();
    this.usageCounter = 0;
    if (this.config.pricing.model === "per-minute") {
      this.startBillingCycle();
    }
    this.logger.info(`PaymentGate started with balance: ${initialBalance} (DEBUG: New Code Active)`);
  }
  stop() {
    if (this.billingTimer) {
      clearInterval(this.billingTimer);
      this.billingTimer = null;
    }
    if (this.gracePeriodTimer) {
      clearTimeout(this.gracePeriodTimer);
      this.gracePeriodTimer = null;
    }
    this.logger.info("PaymentGate stopped");
  }
  // ==========================================================================
  // Usage Tracking & Billing
  // ==========================================================================
  /**
   * Record usage and deduct from balance
   */
  recordUsage(units = 1) {
    const gracePeriodMs = (this.config.gracePeriod || 0) * 1e3;
    const isGracePeriod = Date.now() < this.sessionStartTime + gracePeriodMs;
    console.log(`PaymentGate Debug: config.gracePeriod=${this.config.gracePeriod}, startTime=${this.sessionStartTime}, isGrace=${isGracePeriod}`);
    if (isGracePeriod) {
      this.usageCounter += units;
      return {
        charged: "0",
        newBalance: this.currentBalance,
        needsPayment: false
      };
    }
    const rate = BigInt(this.parseAmount(this.config.pricing.rate));
    const chargeAmount = rate * BigInt(units);
    const currentBal = BigInt(this.currentBalance);
    if (currentBal < chargeAmount) {
      this.emit("balance:depleted");
      return {
        charged: "0",
        newBalance: this.currentBalance,
        needsPayment: true
      };
    }
    const newBalance = currentBal - chargeAmount;
    this.currentBalance = newBalance.toString();
    this.totalSpent = (BigInt(this.totalSpent) + chargeAmount).toString();
    this.usageCounter += units;
    this.emit("balance:update", this.currentBalance, this.totalSpent);
    const threshold = BigInt(this.parseAmount(this.config.lowBalanceThreshold));
    if (newBalance <= threshold && newBalance > 0n) {
      this.emit("balance:low", this.currentBalance, this.config.lowBalanceThreshold);
    }
    return {
      charged: chargeAmount.toString(),
      newBalance: this.currentBalance,
      needsPayment: newBalance <= 0n
    };
  }
  /**
   * Record message and charge accordingly
   */
  recordMessage(byteSize) {
    const model = this.config.pricing.model;
    switch (model) {
      case "per-message":
        return this.recordUsage(1);
      case "per-byte":
        return this.recordUsage(byteSize);
      case "per-token":
        return { charged: "0", newBalance: this.currentBalance, needsPayment: false };
      default:
        return { charged: "0", newBalance: this.currentBalance, needsPayment: false };
    }
  }
  /**
   * Record token usage (for AI models)
   */
  recordTokens(tokenCount) {
    if (this.config.pricing.model !== "per-token") {
      throw new Error("Token billing only available with per-token pricing model");
    }
    return this.recordUsage(tokenCount);
  }
  startBillingCycle() {
    const intervalMs = (this.config.pricing.billingInterval || 60) * 1e3;
    this.billingTimer = setInterval(() => {
      const result = this.recordUsage(1);
      if (result.needsPayment) {
        this.requestPayment("balance_low");
      }
    }, intervalMs);
  }
  // ==========================================================================
  // Payment Requests
  // ==========================================================================
  /**
   * Create a payment request
   */
  requestPayment(reason = "balance_low", amount) {
    const requestId = this.generateRequestId();
    const requiredAmount = amount || this.calculateRequiredAmount();
    const details = {
      requestId,
      amount: requiredAmount,
      currency: this.config.pricing.currency,
      recipient: this.config.recipient,
      networkId: this.config.networks[0],
      deadline: Math.floor(Date.now() / 1e3) + this.config.gracePeriod + 60,
      reason,
      accepts: this.getAcceptedSchemes()
    };
    this.paymentRequests.set(requestId, {
      id: requestId,
      details,
      createdAt: Date.now(),
      status: "pending"
    });
    this.startGracePeriod(requestId);
    this.emit("payment:required", details);
    this.logger.info(`Payment requested: ${requestId} for ${requiredAmount}`);
    return details;
  }
  /**
   * Process received payment
   */
  async processPayment(payload) {
    const requestId = this.findMatchingRequest(payload);
    if (!requestId) {
      this.logger.warn("No matching payment request found");
      return false;
    }
    const request = this.paymentRequests.get(requestId);
    if (!request) {
      return false;
    }
    this.emit("payment:received", payload);
    try {
      const verified = await this.verifyPayment(request.details, payload);
      if (!verified) {
        request.status = "failed";
        this.emit("payment:failed", requestId, "Verification failed");
        return false;
      }
      request.status = "verified";
      request.payload = payload;
      this.clearGracePeriod();
      this.currentBalance = (BigInt(this.currentBalance) + BigInt(request.details.amount)).toString();
      this.totalReceived = (BigInt(this.totalReceived) + BigInt(request.details.amount)).toString();
      this.emit("payment:verified", requestId, request.details.amount);
      this.emit("balance:update", this.currentBalance, this.totalSpent);
      this.settlePayment(request).catch((err) => {
        this.logger.error("Settlement failed:", err);
      });
      return true;
    } catch (error) {
      request.status = "failed";
      this.emit("payment:failed", requestId, error.message);
      return false;
    }
  }
  // ==========================================================================
  // Verification & Settlement
  // ==========================================================================
  async verifyPayment(details, payload) {
    if (payload.scheme.scheme === "nitrolite") {
      return this.verifyNitrolitePayment(payload);
    }
    if (payload.scheme.scheme.startsWith("x402")) {
      return this.verifyX402Payment(details, payload);
    }
    return false;
  }
  async verifyNitrolitePayment(payload) {
    return true;
  }
  async verifyX402Payment(details, payload) {
    if (!this.config.facilitatorUrl) {
      throw new Error("Facilitator URL not configured");
    }
    try {
      const response = await fetch(`${this.config.facilitatorUrl}/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          paymentDetails: details,
          paymentPayload: payload
        })
      });
      if (!response.ok) {
        return false;
      }
      const result = await response.json();
      return result.valid === true;
    } catch (error) {
      this.logger.error("Verification request failed:", error);
      return false;
    }
  }
  async settlePayment(request) {
    if (!request.payload) {
      throw new Error("No payment payload");
    }
    if (request.payload.scheme.scheme.startsWith("x402") && this.config.facilitatorUrl) {
      const response = await fetch(`${this.config.facilitatorUrl}/settle`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          paymentDetails: request.details,
          paymentPayload: request.payload
        })
      });
      if (!response.ok) {
        throw new Error("Settlement failed");
      }
      const result = await response.json();
      request.status = "settled";
      request.receipt = {
        id: result.receiptId || request.id,
        amount: request.details.amount,
        currency: request.details.currency,
        txHash: result.transactionHash,
        timestamp: Date.now(),
        status: "settled"
      };
      this.emit("payment:settled", request.receipt);
    } else {
      request.status = "settled";
      request.receipt = {
        id: request.id,
        amount: request.details.amount,
        currency: request.details.currency,
        timestamp: Date.now(),
        status: "settled"
      };
      this.emit("payment:settled", request.receipt);
    }
  }
  // ==========================================================================
  // Grace Period Management
  // ==========================================================================
  startGracePeriod(requestId) {
    if (this.gracePeriodTimer) {
      clearTimeout(this.gracePeriodTimer);
    }
    this.gracePeriodTimer = setTimeout(() => {
      const request = this.paymentRequests.get(requestId);
      if (request && request.status === "pending") {
        request.status = "expired";
        this.emit("payment:failed", requestId, "Grace period expired");
      }
    }, this.config.gracePeriod * 1e3);
  }
  clearGracePeriod() {
    if (this.gracePeriodTimer) {
      clearTimeout(this.gracePeriodTimer);
      this.gracePeriodTimer = null;
    }
  }
  // ==========================================================================
  // Helpers
  // ==========================================================================
  generateRequestId() {
    return `pay_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
  }
  calculateRequiredAmount() {
    const rate = BigInt(this.parseAmount(this.config.pricing.rate));
    const minUnits = BigInt(this.config.pricing.minUnits || 10);
    return (rate * minUnits).toString();
  }
  getAcceptedSchemes() {
    const schemes = [];
    for (const network of this.config.networks) {
      schemes.push({
        scheme: "nitrolite",
        networkId: network
      });
      if (this.config.facilitatorUrl) {
        schemes.push({
          scheme: "x402-exact",
          networkId: network
        });
      }
    }
    return schemes;
  }
  findMatchingRequest(payload) {
    for (const [id, request] of this.paymentRequests) {
      if (request.status === "pending") {
        if (request.details.amount === payload.payload.amount && request.details.deadline > Date.now() / 1e3) {
          return id;
        }
      }
    }
    return null;
  }
  parseAmount(amount) {
    if (amount.includes(".")) {
      const [whole, decimal] = amount.split(".");
      const decimals = 6;
      const paddedDecimal = decimal.padEnd(decimals, "0").slice(0, decimals);
      return whole + paddedDecimal;
    }
    return amount;
  }
  // ==========================================================================
  // Getters
  // ==========================================================================
  getBalance() {
    return this.currentBalance;
  }
  getTotalSpent() {
    return this.totalSpent;
  }
  getTotalReceived() {
    return this.totalReceived;
  }
  getUsageCount() {
    return this.usageCounter;
  }
  getSessionDuration() {
    return Math.floor((Date.now() - this.sessionStartTime) / 1e3);
  }
  getPendingRequests() {
    return Array.from(this.paymentRequests.values()).filter(
      (r) => r.status === "pending"
    );
  }
};

// src/payment/X402Handler.ts
var X402Handler = class {
  config;
  logger;
  constructor(config) {
    this.config = {
      ...config,
      version: config.version || "2"
    };
    this.logger = config.logger || console;
  }
  // ==========================================================================
  // Payment Required Response
  // ==========================================================================
  /**
   * Create a 402 Payment Required response
   */
  createPaymentRequired(amount, resource, timeoutSeconds = 300) {
    const accepts = [];
    for (const network of this.config.networks) {
      accepts.push({
        scheme: "exact",
        network: this.networkToX402Network(network),
        maxAmountRequired: amount,
        resource,
        payTo: this.config.recipient,
        maxTimeoutSeconds: timeoutSeconds
      });
    }
    return {
      status: 402,
      accepts,
      version: this.config.version
    };
  }
  /**
   * Create HTTP headers for 402 response
   */
  createPaymentRequiredHeaders(amount, resource) {
    const paymentRequired = this.createPaymentRequired(amount, resource);
    return {
      "X-Payment-Required": "true",
      "X-Payment-Version": this.config.version,
      "X-Payment-Details": Buffer.from(JSON.stringify(paymentRequired)).toString("base64")
    };
  }
  // ==========================================================================
  // Payment Verification
  // ==========================================================================
  /**
   * Parse payment signature from request header
   */
  parsePaymentSignature(header) {
    try {
      const decoded = Buffer.from(header, "base64").toString("utf-8");
      return JSON.parse(decoded);
    } catch (error) {
      this.logger.error("Failed to parse payment signature:", error);
      return null;
    }
  }
  /**
   * Verify payment signature with facilitator
   */
  async verifyPayment(signature, expectedAmount, expectedResource) {
    if (signature.amount !== expectedAmount) {
      return { valid: false, error: "Amount mismatch" };
    }
    if (signature.resource !== expectedResource) {
      return { valid: false, error: "Resource mismatch" };
    }
    if (signature.validUntil < Date.now() / 1e3) {
      return { valid: false, error: "Payment expired" };
    }
    try {
      const response = await fetch(`${this.config.facilitatorUrl}/verify`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          x402Version: this.config.version,
          paymentPayload: signature
        })
      });
      if (!response.ok) {
        const error = await response.text();
        return { valid: false, error };
      }
      const result = await response.json();
      return { valid: result.isValid === true };
    } catch (error) {
      this.logger.error("Verification request failed:", error);
      return { valid: false, error: "Verification request failed" };
    }
  }
  // ==========================================================================
  // Payment Settlement
  // ==========================================================================
  /**
   * Settle payment with facilitator
   */
  async settlePayment(signature) {
    try {
      const response = await fetch(`${this.config.facilitatorUrl}/settle`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          x402Version: this.config.version,
          paymentPayload: signature
        })
      });
      if (!response.ok) {
        const error = await response.text();
        return { success: false, error };
      }
      const result = await response.json();
      return {
        success: true,
        transactionHash: result.transactionHash,
        receiptId: result.receiptId
      };
    } catch (error) {
      this.logger.error("Settlement request failed:", error);
      return { success: false, error: "Settlement request failed" };
    }
  }
  // ==========================================================================
  // Payment Creation (Client-side)
  // ==========================================================================
  /**
   * Create a payment signature for x402
   */
  async createPaymentSignature(signer, option, amount) {
    const paymentAmount = amount || option.maxAmountRequired;
    const nonce = this.generateNonce();
    const validUntil = Math.floor(Date.now() / 1e3) + option.maxTimeoutSeconds;
    const domain = {
      name: "x402",
      version: this.config.version,
      chainId: this.networkToChainId(option.network)
    };
    const types = {
      Payment: [
        { name: "payTo", type: "address" },
        { name: "amount", type: "uint256" },
        { name: "resource", type: "string" },
        { name: "nonce", type: "string" },
        { name: "validUntil", type: "uint256" }
      ]
    };
    const message = {
      payTo: option.payTo,
      amount: BigInt(paymentAmount),
      resource: option.resource,
      nonce,
      validUntil: BigInt(validUntil)
    };
    const signature = await signer.signTypedData(domain, types, message);
    return {
      scheme: option.scheme,
      network: option.network,
      amount: paymentAmount,
      payTo: option.payTo,
      resource: option.resource,
      nonce,
      validUntil,
      signature,
      payer: signer.address
    };
  }
  /**
   * Encode payment signature for HTTP header
   */
  encodePaymentSignature(signature) {
    return Buffer.from(JSON.stringify(signature)).toString("base64");
  }
  // ==========================================================================
  // Conversion Helpers
  // ==========================================================================
  /**
   * Convert PayStream PaymentDetails to x402 options
   */
  paymentDetailsToX402(details) {
    return details.accepts.filter((s) => s.scheme.startsWith("x402")).map((scheme) => ({
      scheme: scheme.scheme === "x402-exact" ? "exact" : "upto",
      network: this.networkToX402Network(scheme.networkId),
      maxAmountRequired: details.amount,
      resource: details.requestId,
      payTo: details.recipient,
      maxTimeoutSeconds: details.deadline - Math.floor(Date.now() / 1e3)
    }));
  }
  /**
   * Convert x402 signature to PayStream PaymentPayload
   */
  x402ToPaymentPayload(signature) {
    return {
      scheme: {
        scheme: signature.scheme === "exact" ? "x402-exact" : "x402-upto",
        networkId: this.x402NetworkToNetwork(signature.network)
      },
      signature: signature.signature,
      payload: signature,
      timestamp: Date.now()
    };
  }
  // ==========================================================================
  // Private Helpers
  // ==========================================================================
  generateNonce() {
    return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
  }
  networkToX402Network(network) {
    const mapping = {
      ethereum: "ethereum",
      polygon: "polygon",
      base: "base",
      arbitrum: "arbitrum-one",
      optimism: "optimism",
      celo: "celo"
    };
    return mapping[network] || network;
  }
  x402NetworkToNetwork(network) {
    const mapping = {
      ethereum: "ethereum",
      polygon: "polygon",
      base: "base",
      "arbitrum-one": "arbitrum",
      optimism: "optimism",
      celo: "celo"
    };
    return mapping[network] || "ethereum";
  }
  networkToChainId(network) {
    const mapping = {
      ethereum: 1,
      polygon: 137,
      base: 8453,
      "arbitrum-one": 42161,
      optimism: 10,
      celo: 42220
    };
    return mapping[network] || 1;
  }
  // ==========================================================================
  // Express Middleware Helper
  // ==========================================================================
  /**
   * Create middleware function for Express/Fastify
   */
  createMiddleware(options) {
    return async (req, res, next) => {
      const paymentHeader = req.headers["payment-signature"];
      if (!paymentHeader) {
        const amount2 = options.getAmount(req);
        const resource2 = options.getResource(req);
        const paymentRequired = this.createPaymentRequired(amount2, resource2);
        res.status(402).json(paymentRequired);
        return;
      }
      const signature = this.parsePaymentSignature(paymentHeader);
      if (!signature) {
        res.status(400).json({ error: "Invalid payment signature" });
        return;
      }
      const amount = options.getAmount(req);
      const resource = options.getResource(req);
      const verification = await this.verifyPayment(signature, amount, resource);
      if (!verification.valid) {
        res.status(402).json({
          status: 402,
          error: verification.error,
          accepts: this.createPaymentRequired(amount, resource).accepts
        });
        return;
      }
      const settlement = await this.settlePayment(signature);
      if (!settlement.success) {
        res.status(402).json({
          status: 402,
          error: "Payment settlement failed",
          accepts: this.createPaymentRequired(amount, resource).accepts
        });
        return;
      }
      req.paymentReceipt = {
        amount: signature.amount,
        transactionHash: settlement.transactionHash,
        receiptId: settlement.receiptId
      };
      res.setHeader(
        "PAYMENT-RESPONSE",
        Buffer.from(JSON.stringify(settlement)).toString("base64")
      );
      next();
    };
  }
};

// src/websocket/PayStreamSocket.ts
var import_eventemitter33 = require("eventemitter3");
var DEFAULT_SOCKET_CONFIG = {
  autoReconnect: true,
  maxReconnectAttempts: 5,
  reconnectInterval: 3e3,
  heartbeatInterval: 3e4,
  connectionTimeout: 1e4
};
var PayStreamSocket = class extends import_eventemitter33.EventEmitter {
  config;
  logger;
  ws = null;
  state = "disconnected";
  info;
  reconnectAttempts = 0;
  reconnectTimer = null;
  heartbeatTimer = null;
  connectionTimer = null;
  messageQueue = [];
  messageCounter = 0;
  sequenceNumber = 0;
  constructor(config) {
    super();
    this.config = { ...DEFAULT_SOCKET_CONFIG, ...config };
    this.logger = config.logger || console;
    this.info = {
      state: "disconnected",
      url: config.url,
      reconnectAttempts: 0
    };
  }
  // ==========================================================================
  // Connection Management
  // ==========================================================================
  async connect() {
    if (this.state === "connecting" || this.state === "active") {
      this.logger.warn("Already connected or connecting");
      return;
    }
    this.setState("connecting");
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(
          this.config.url,
          this.config.protocols
        );
        this.connectionTimer = setTimeout(() => {
          this.ws?.close();
          reject(this.createError("CONNECTION_FAILED", "Connection timeout"));
        }, this.config.connectionTimeout);
        this.ws.onopen = () => {
          this.handleOpen();
          resolve();
        };
        this.ws.onclose = (event) => {
          this.handleClose(event.code, event.reason);
        };
        this.ws.onerror = (event) => {
          this.handleError(event);
          reject(this.createError("CONNECTION_FAILED", "WebSocket error"));
        };
        this.ws.onmessage = (event) => {
          this.handleMessage(event.data);
        };
      } catch (error) {
        this.setState("error");
        reject(error);
      }
    });
  }
  disconnect(code = 1e3, reason = "Client disconnect") {
    this.clearTimers();
    if (this.ws) {
      this.ws.close(code, reason);
      this.ws = null;
    }
    this.setState("disconnected");
  }
  // ==========================================================================
  // Message Handling
  // ==========================================================================
  send(type, action, data) {
    const message = this.createMessage(type, action, data);
    this.sendRaw(message);
    return message.id;
  }
  sendData(data) {
    return this.send("DATA", "message", data);
  }
  sendPayment(action, data) {
    return this.send("PAYMENT", action, data);
  }
  sendControl(action, data) {
    return this.send("CONTROL", action, data);
  }
  sendRaw(message) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.messageQueue.push(message);
      this.logger.warn("Message queued - not connected");
      return;
    }
    try {
      this.ws.send(JSON.stringify(message));
      this.logger.debug("Sent:", message.type, message.payload.action);
    } catch (error) {
      this.logger.error("Send failed:", error);
      this.emit("error", this.createError("NETWORK_ERROR", "Send failed"));
    }
  }
  handleMessage(data) {
    try {
      const raw = typeof data === "string" ? data : data.toString();
      const message = JSON.parse(raw);
      this.logger.debug("Received:", message.type, message.payload?.action);
      this.emit("message", message);
      switch (message.type) {
        case "DATA":
          this.emit("data", message.payload.data);
          break;
        case "PAYMENT":
          this.handlePaymentMessage(message);
          break;
        case "CONTROL":
          this.handleControlMessage(message);
          break;
        case "PING":
          this.sendPong();
          break;
        case "PONG":
          break;
        case "ERROR":
          this.handleErrorMessage(message);
          break;
      }
    } catch (error) {
      this.logger.error("Failed to parse message:", error);
    }
  }
  handlePaymentMessage(message) {
    this.emit("payment", message);
    const action = message.payload.action;
    const data = message.payload.data;
    switch (action) {
      case "PAYMENT_REQUIRED":
        this.setState("awaiting_payment");
        this.emit("payment:required", data.details || data);
        break;
      case "PAYMENT_VERIFIED":
        this.setState("active");
        break;
      case "PAYMENT_FAILED":
        this.emit("error", this.createError("PAYMENT_FAILED", data.reason));
        break;
    }
  }
  handleControlMessage(message) {
    this.emit("control", message);
    const action = message.payload.action;
    const data = message.payload.data;
    switch (action) {
      case "SESSION_START":
        this.info.sessionId = data.appSessionId;
        this.setState("active");
        this.emit("session:start", data.appSessionId, data.pricing);
        break;
      case "SESSION_END":
        this.info.sessionId = void 0;
        this.emit("session:end", data.reason);
        break;
      case "STREAM_PAUSE":
      case "SESSION_PAUSE":
        this.setState("paused");
        this.emit("session:pause", data.reason);
        break;
      case "STREAM_RESUME":
      case "SESSION_RESUME":
        this.setState("active");
        this.emit("session:resume");
        break;
      case "HEARTBEAT":
        this.sendPong();
        break;
    }
  }
  handleErrorMessage(message) {
    const data = message.payload.data;
    this.emit("error", data);
  }
  // ==========================================================================
  // Connection Lifecycle
  // ==========================================================================
  handleOpen() {
    this.clearConnectionTimer();
    this.reconnectAttempts = 0;
    this.info.connectedAt = Date.now();
    this.info.reconnectAttempts = 0;
    this.startHeartbeat();
    this.flushMessageQueue();
    this.logger.info("WebSocket connected");
    this.emit("open");
    this.setState("awaiting_payment");
  }
  handleClose(code, reason) {
    this.clearTimers();
    this.ws = null;
    const wasConnected = this.state === "active" || this.state === "paused";
    this.setState("disconnected");
    this.logger.info(`WebSocket closed: ${code} ${reason}`);
    this.emit("close", code, reason);
    if (this.config.autoReconnect && code !== 1e3 && wasConnected) {
      this.scheduleReconnect();
    }
  }
  handleError(event) {
    this.clearConnectionTimer();
    this.logger.error("WebSocket error");
    this.emit("error", this.createError("NETWORK_ERROR", "WebSocket error"));
  }
  // ==========================================================================
  // Reconnection
  // ==========================================================================
  scheduleReconnect() {
    if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
      this.logger.error("Max reconnection attempts reached");
      this.emit("error", this.createError("CONNECTION_FAILED", "Max reconnection attempts exceeded"));
      return;
    }
    this.reconnectAttempts++;
    this.info.reconnectAttempts = this.reconnectAttempts;
    const delay = this.config.reconnectInterval * Math.pow(2, this.reconnectAttempts - 1);
    this.logger.info(`Reconnecting in ${delay}ms (${this.reconnectAttempts}/${this.config.maxReconnectAttempts})`);
    this.emit("reconnecting", this.reconnectAttempts);
    this.reconnectTimer = setTimeout(() => {
      this.connect().catch((err) => {
        this.logger.error("Reconnection failed:", err);
      });
    }, delay);
  }
  // ==========================================================================
  // Heartbeat
  // ==========================================================================
  startHeartbeat() {
    this.heartbeatTimer = setInterval(() => {
      this.sendPing();
    }, this.config.heartbeatInterval);
  }
  sendPing() {
    const message = this.createMessage("PING", "ping", { timestamp: Date.now() });
    this.sendRaw(message);
  }
  sendPong() {
    const message = this.createMessage("PONG", "pong", { timestamp: Date.now() });
    this.sendRaw(message);
  }
  // ==========================================================================
  // State Management
  // ==========================================================================
  setState(newState) {
    if (this.state === newState) return;
    const prevState = this.state;
    this.state = newState;
    this.info.state = newState;
    this.info.lastActivity = Date.now();
    this.logger.debug(`State: ${prevState} -> ${newState}`);
    this.emit("state:change", newState, prevState);
  }
  getState() {
    return this.state;
  }
  getInfo() {
    return { ...this.info };
  }
  isConnected() {
    return this.state === "active";
  }
  isPaused() {
    return this.state === "paused";
  }
  isAwaitingPayment() {
    return this.state === "awaiting_payment";
  }
  // ==========================================================================
  // Helpers
  // ==========================================================================
  createMessage(type, action, data) {
    return {
      type,
      id: this.nextMessageId(),
      timestamp: Date.now(),
      seq: ++this.sequenceNumber,
      payload: {
        action,
        data
      }
    };
  }
  nextMessageId() {
    return `msg_${Date.now()}_${++this.messageCounter}`;
  }
  createError(code, message, details) {
    return {
      code,
      message,
      details,
      timestamp: Date.now(),
      recoverable: ["CONNECTION_FAILED", "NETWORK_ERROR", "RATE_LIMITED"].includes(code)
    };
  }
  flushMessageQueue() {
    while (this.messageQueue.length > 0) {
      const message = this.messageQueue.shift();
      if (message) {
        this.sendRaw(message);
      }
    }
  }
  clearTimers() {
    this.clearConnectionTimer();
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }
  clearConnectionTimer() {
    if (this.connectionTimer) {
      clearTimeout(this.connectionTimer);
      this.connectionTimer = null;
    }
  }
  // ==========================================================================
  // Cleanup
  // ==========================================================================
  dispose() {
    this.disconnect();
    this.removeAllListeners();
  }
};

// src/utils/ENSResolver.ts
var import_viem = require("viem");
var import_chains = require("viem/chains");
var client = (0, import_viem.createPublicClient)({
  chain: import_chains.mainnet,
  transport: (0, import_viem.http)()
});
async function resolveENSName(address) {
  try {
    return await client.getEnsName({ address });
  } catch (e) {
    return null;
  }
}
async function resolveENSAddress(name) {
  try {
    const addr = await client.getEnsAddress({ name });
    return addr || null;
  } catch (e) {
    return null;
  }
}

// src/index.ts
var VERSION = "1.0.0";
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  DEFAULT_TIMEOUTS,
  NitroliteChannel,
  PayStreamSocket,
  PaymentGate,
  VERSION,
  X402Handler,
  resolveENSAddress,
  resolveENSName
});
