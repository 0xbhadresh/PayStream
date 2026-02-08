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

// src/react.ts
var react_exports = {};
__export(react_exports, {
  PayStreamClient: () => PayStreamClient,
  PayStreamProvider: () => PayStreamProvider,
  usePayStream: () => usePayStream,
  usePayStreamConnection: () => usePayStreamConnection,
  usePayStreamErrors: () => usePayStreamErrors,
  usePayStreamMessaging: () => usePayStreamMessaging,
  usePayStreamMetrics: () => usePayStreamMetrics,
  usePayStreamPayments: () => usePayStreamPayments,
  usePayStreamSession: () => usePayStreamSession,
  usePayStreamSubscription: () => usePayStreamSubscription
});
module.exports = __toCommonJS(react_exports);

// src/hooks/usePayStream.tsx
var import_react = require("react");

// src/PayStreamClient.ts
var import_eventemitter3 = require("eventemitter3");
var import_core = require("@paystream/core");
var PayStreamClient = class extends import_eventemitter3.EventEmitter {
  config;
  logger;
  timeouts;
  // Components
  socket = null;
  channel = null;
  x402 = null;
  // State
  sessionId = null;
  pricing = null;
  currentBalance = "0";
  totalSpent = "0";
  approvedSpend = "0";
  // Metrics
  metrics = {
    messagesReceived: 0,
    messagesSent: 0,
    bytesReceived: 0,
    bytesSent: 0,
    totalSpent: "0",
    currentBalance: "0",
    sessionDuration: 0,
    averageLatency: 0,
    paymentsMade: 0
  };
  sessionStartTime = 0;
  latencies = [];
  constructor(config) {
    super();
    this.config = {
      currency: "USDC",
      autoApprove: false,
      autoReconnect: true,
      maxReconnectAttempts: 5,
      networkId: "base",
      ...config
    };
    this.logger = config.logger || console;
    this.timeouts = { ...import_core.DEFAULT_TIMEOUTS, ...config.timeouts };
    this.approvedSpend = config.maxSpend;
    if (config.facilitatorUrl) {
      this.x402 = new import_core.X402Handler({
        facilitatorUrl: config.facilitatorUrl,
        recipient: "0x0000000000000000000000000000000000000000",
        // Will be set by server
        networks: [config.networkId || "base"],
        currencies: [config.currency || "USDC"],
        logger: this.logger
      });
    }
  }
  // ==========================================================================
  // Connection
  // ==========================================================================
  async connect() {
    this.logger.info(`Connecting to PayStream: ${this.config.serverUrl}`);
    this.socket = new import_core.PayStreamSocket({
      url: this.config.serverUrl,
      autoReconnect: this.config.autoReconnect,
      maxReconnectAttempts: this.config.maxReconnectAttempts,
      reconnectInterval: 3e3,
      heartbeatInterval: this.timeouts.heartbeat,
      connectionTimeout: this.timeouts.connection,
      logger: this.logger
    });
    this.setupSocketEvents();
    await this.socket.connect();
    if (this.config.clearNodeUrl) {
      await this.initializeChannel();
    }
  }
  async disconnect() {
    this.logger.info("Disconnecting from PayStream");
    if (this.sessionId && this.channel) {
      try {
        await this.channel.closeAppSession(this.sessionId);
      } catch (error) {
        this.logger.error("Failed to close session:", error);
      }
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    if (this.channel) {
      this.channel.disconnect();
      this.channel = null;
    }
    this.emit("disconnect", "User initiated disconnect");
  }
  async initializeChannel() {
    if (!this.config.clearNodeUrl) return;
    this.channel = new import_core.NitroliteChannel(
      {
        clearNodeUrl: this.config.clearNodeUrl,
        channelId: this.config.channelId,
        networks: [this.config.networkId],
        autoCreate: true
      },
      {
        address: this.config.wallet.address,
        signMessage: this.config.wallet.signMessage,
        signTypedData: this.config.wallet.signTypedData
      },
      this.logger
    );
    this.channel.on("authenticated", (jwt) => {
      this.logger.info("Nitrolite channel authenticated");
    });
    this.channel.on("session:created", (session) => {
      this.sessionId = session.id;
      this.emit("session:start", session.id, this.pricing);
    });
    this.channel.on("error", (error) => {
      this.emit("error", {
        code: "CHANNEL_ERROR",
        message: error.message,
        timestamp: Date.now(),
        recoverable: true
      });
    });
    await this.channel.connect();
  }
  // ==========================================================================
  // Messaging
  // ==========================================================================
  /**
   * Send data to the server
   */
  send(data) {
    if (!this.socket || !this.socket.isConnected()) {
      throw new Error("Not connected");
    }
    const dataStr = typeof data === "string" ? data : JSON.stringify(data);
    this.metrics.messagesSent++;
    this.metrics.bytesSent += dataStr.length;
    this.socket.sendData(data);
  }
  /**
   * Subscribe to a topic/channel
   */
  subscribe(topic, handler) {
    const listener = (msg) => {
      const payload = msg.payload;
      if (payload.topic === topic) {
        handler(payload.data);
      }
    };
    this.socket?.on("message", listener);
    this.socket?.sendControl("SUBSCRIBE", { topic });
    return () => {
      this.socket?.off("message", listener);
      this.socket?.sendControl("UNSUBSCRIBE", { topic });
    };
  }
  // ==========================================================================
  // Payment Handling
  // ==========================================================================
  async handlePaymentRequired(details) {
    this.logger.info("Payment required:", details.amount, details.currency);
    this.emit("payment:required", details);
    const canAutoApprove = this.canAutoApprove(details.amount);
    if (canAutoApprove) {
      await this.makePayment(details);
    }
  }
  canAutoApprove(amount) {
    if (!this.config.autoApprove) return false;
    const requested = BigInt(amount);
    const approved = BigInt(this.approvedSpend);
    const spent = BigInt(this.totalSpent);
    return spent + requested <= approved;
  }
  /**
   * Make a payment (called automatically or manually)
   */
  async makePayment(details) {
    this.emit("payment:pending", details.amount);
    try {
      const scheme = this.selectPaymentScheme(details.accepts);
      let payload;
      if (scheme.scheme === "nitrolite" && this.channel && this.sessionId) {
        await this.channel.sendPayment(
          this.sessionId,
          details.recipient,
          details.amount
        );
        payload = {
          scheme,
          signature: "0x",
          // Handled by channel
          payload: { sessionId: this.sessionId },
          timestamp: Date.now()
        };
      } else if (scheme.scheme.startsWith("x402") && this.x402) {
        const x402Options = this.x402.paymentDetailsToX402(details);
        const signature = await this.x402.createPaymentSignature(
          this.config.wallet,
          x402Options[0],
          details.amount
        );
        payload = this.x402.x402ToPaymentPayload(signature);
      } else {
        throw new Error("No supported payment scheme");
      }
      this.socket?.sendPayment("PAYMENT_SIGNATURE", {
        requestId: details.requestId,
        payload
      });
      this.totalSpent = (BigInt(this.totalSpent) + BigInt(details.amount)).toString();
      this.metrics.totalSpent = this.totalSpent;
      this.metrics.paymentsMade++;
      this.emit("payment:success", details.amount);
    } catch (error) {
      this.logger.error("Payment failed:", error);
      this.emit("payment:failed", {
        code: "PAYMENT_FAILED",
        message: error.message,
        timestamp: Date.now(),
        recoverable: true
      });
    }
  }
  selectPaymentScheme(schemes) {
    if (this.channel?.authenticated) {
      const nitro = schemes.find((s) => s.scheme === "nitrolite");
      if (nitro) return nitro;
    }
    const x402 = schemes.find((s) => s.scheme.startsWith("x402"));
    if (x402) return x402;
    if (schemes.length > 0) {
      return schemes[0];
    }
    throw new Error("No payment scheme available");
  }
  // ==========================================================================
  // Event Handling
  // ==========================================================================
  setupSocketEvents() {
    if (!this.socket) return;
    this.socket.on("open", () => {
      this.sessionStartTime = Date.now();
      this.emit("connect");
    });
    this.socket.on("close", (code, reason) => {
      this.calculateFinalMetrics();
      this.emit("disconnect", reason);
    });
    this.socket.on("reconnecting", (attempt) => {
      this.emit("reconnecting", attempt);
    });
    this.socket.on("state:change", (state, prevState) => {
      this.emit("state:change", state, prevState);
    });
    this.socket.on("session:start", (sessionId, pricing) => {
      this.sessionId = sessionId;
      this.pricing = pricing;
      this.sessionStartTime = Date.now();
      this.emit("session:start", sessionId, pricing);
    });
    this.socket.on("session:pause", (reason) => {
      this.emit("session:pause", reason);
    });
    this.socket.on("session:resume", () => {
      this.emit("session:resume");
    });
    this.socket.on("session:end", (reason) => {
      this.calculateFinalMetrics();
      this.emit("session:end", {
        reason,
        finalBalance: this.currentBalance,
        totalSpent: this.totalSpent,
        messageCount: this.metrics.messagesReceived,
        duration: Math.floor((Date.now() - this.sessionStartTime) / 1e3)
      });
    });
    this.socket.on("payment:required", (details) => {
      this.handlePaymentRequired(details);
    });
    this.socket.on("data", (data) => {
      this.metrics.messagesReceived++;
      if (typeof data === "string") {
        this.metrics.bytesReceived += data.length;
      }
      this.emit("message", data);
    });
    this.socket.on("error", (error) => {
      this.emit("error", error);
    });
  }
  // ==========================================================================
  // Metrics
  // ==========================================================================
  getMetrics() {
    this.metrics.currentBalance = this.currentBalance;
    this.metrics.sessionDuration = Math.floor((Date.now() - this.sessionStartTime) / 1e3);
    if (this.latencies.length > 0) {
      this.metrics.averageLatency = this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length;
    }
    return { ...this.metrics };
  }
  calculateFinalMetrics() {
    this.metrics.sessionDuration = Math.floor((Date.now() - this.sessionStartTime) / 1e3);
    this.metrics.currentBalance = this.currentBalance;
    this.metrics.totalSpent = this.totalSpent;
  }
  recordLatency(ms) {
    this.latencies.push(ms);
    if (this.latencies.length > 100) {
      this.latencies.shift();
    }
  }
  // ==========================================================================
  // State Getters
  // ==========================================================================
  get connected() {
    return this.socket?.isConnected() ?? false;
  }
  get paused() {
    return this.socket?.isPaused() ?? false;
  }
  get awaitingPayment() {
    return this.socket?.isAwaitingPayment() ?? false;
  }
  get balance() {
    return this.currentBalance;
  }
  get spent() {
    return this.totalSpent;
  }
  get session() {
    return this.sessionId;
  }
  get state() {
    return this.socket?.getState() ?? "disconnected";
  }
  // ==========================================================================
  // Cleanup
  // ==========================================================================
  dispose() {
    this.disconnect();
    this.removeAllListeners();
  }
};

// src/hooks/usePayStream.tsx
var import_jsx_runtime = require("react/jsx-runtime");
var PayStreamContext = (0, import_react.createContext)(null);
function PayStreamProvider({
  config,
  wallet,
  autoConnect = false,
  children
}) {
  const [client, setClient] = (0, import_react.useState)(null);
  const [state, setState] = (0, import_react.useState)("disconnected");
  const [sessionId, setSessionId] = (0, import_react.useState)(null);
  const [balance, setBalance] = (0, import_react.useState)("0");
  const [pricing, setPricing] = (0, import_react.useState)(null);
  const [metrics, setMetrics] = (0, import_react.useState)(null);
  const [error, setError] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!wallet) {
      setClient(null);
      return;
    }
    const newClient = new PayStreamClient({
      ...config,
      wallet
    });
    newClient.on("state:change", (newState) => {
      setState(newState);
    });
    newClient.on("session:start", (id, pricingModel) => {
      setSessionId(id);
      setPricing(pricingModel);
    });
    newClient.on("session:end", () => {
      setSessionId(null);
      setPricing(null);
    });
    newClient.on("balance:update", (data) => {
      setBalance(data.currentBalance);
    });
    newClient.on("error", (err) => {
      setError(err);
    });
    setClient(newClient);
    if (autoConnect) {
      newClient.connect().catch((err) => {
        console.error("Auto-connect failed:", err);
      });
    }
    return () => {
      newClient.dispose();
    };
  }, [wallet, JSON.stringify(config), autoConnect]);
  (0, import_react.useEffect)(() => {
    if (!client) return;
    const interval = setInterval(() => {
      setMetrics(client.getMetrics());
    }, 1e3);
    return () => clearInterval(interval);
  }, [client]);
  const connect = (0, import_react.useCallback)(async () => {
    if (!client) throw new Error("Client not initialized");
    await client.connect();
  }, [client]);
  const disconnect = (0, import_react.useCallback)(async () => {
    if (!client) return;
    await client.disconnect();
  }, [client]);
  const send = (0, import_react.useCallback)((data) => {
    if (!client) throw new Error("Client not initialized");
    client.send(data);
  }, [client]);
  const makePayment = (0, import_react.useCallback)(async (details) => {
    if (!client) throw new Error("Client not initialized");
    await client.makePayment(details);
  }, [client]);
  const value = (0, import_react.useMemo)(() => ({
    client,
    state,
    connected: state === "active",
    paused: state === "paused",
    awaitingPayment: state === "awaiting_payment",
    sessionId,
    balance,
    pricing,
    metrics,
    error,
    connect,
    disconnect,
    send,
    makePayment
  }), [client, state, sessionId, balance, pricing, metrics, error, connect, disconnect, send, makePayment]);
  return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(PayStreamContext.Provider, { value, children });
}
function usePayStream() {
  const context = (0, import_react.useContext)(PayStreamContext);
  if (!context) {
    throw new Error("usePayStream must be used within a PayStreamProvider");
  }
  return context;
}
function usePayStreamConnection() {
  const { state, connected, paused, awaitingPayment, connect, disconnect } = usePayStream();
  return { state, connected, paused, awaitingPayment, connect, disconnect };
}
function usePayStreamSession() {
  const { sessionId, pricing, balance, metrics } = usePayStream();
  return { sessionId, pricing, balance, metrics };
}
function usePayStreamMessaging() {
  const { client, send, connected } = usePayStream();
  const [lastMessage, setLastMessage] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!client) return;
    const handler = (data) => {
      setLastMessage(data);
    };
    client.on("message", handler);
    return () => {
      client.off("message", handler);
    };
  }, [client]);
  return { send, lastMessage, canSend: connected };
}
function usePayStreamPayments() {
  const { client, balance, makePayment } = usePayStream();
  const [paymentRequired, setPaymentRequired] = (0, import_react.useState)(null);
  const [isPaying, setIsPaying] = (0, import_react.useState)(false);
  (0, import_react.useEffect)(() => {
    if (!client) return;
    const handleRequired = (details) => {
      setPaymentRequired(details);
    };
    const handleSuccess = () => {
      setPaymentRequired(null);
      setIsPaying(false);
    };
    const handleFailed = () => {
      setIsPaying(false);
    };
    client.on("payment:required", handleRequired);
    client.on("payment:success", handleSuccess);
    client.on("payment:failed", handleFailed);
    return () => {
      client.off("payment:required", handleRequired);
      client.off("payment:success", handleSuccess);
      client.off("payment:failed", handleFailed);
    };
  }, [client]);
  const pay = (0, import_react.useCallback)(async () => {
    if (!paymentRequired) return;
    setIsPaying(true);
    try {
      await makePayment(paymentRequired);
    } catch (error) {
      setIsPaying(false);
      throw error;
    }
  }, [paymentRequired, makePayment]);
  return { paymentRequired, isPaying, balance, pay };
}
function usePayStreamSubscription(topic, onMessage) {
  const { client, connected } = usePayStream();
  const [messages, setMessages] = (0, import_react.useState)([]);
  const [lastMessage, setLastMessage] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!client || !connected) return;
    const unsubscribe = client.subscribe(topic, (data) => {
      const typedData = data;
      setLastMessage(typedData);
      setMessages((prev) => [...prev, typedData]);
      onMessage?.(typedData);
    });
    return unsubscribe;
  }, [client, connected, topic, onMessage]);
  const clearMessages = (0, import_react.useCallback)(() => {
    setMessages([]);
    setLastMessage(null);
  }, []);
  return { messages, lastMessage, clearMessages };
}
function usePayStreamMetrics(intervalMs = 1e3) {
  const { client } = usePayStream();
  const [metrics, setMetrics] = (0, import_react.useState)(null);
  (0, import_react.useEffect)(() => {
    if (!client) return;
    const update = () => {
      setMetrics(client.getMetrics());
    };
    update();
    const interval = setInterval(update, intervalMs);
    return () => clearInterval(interval);
  }, [client, intervalMs]);
  return metrics;
}
function usePayStreamErrors() {
  const { client, error } = usePayStream();
  const [errors, setErrors] = (0, import_react.useState)([]);
  (0, import_react.useEffect)(() => {
    if (!client) return;
    const handler = (err) => {
      setErrors((prev) => [...prev, err]);
    };
    client.on("error", handler);
    return () => {
      client.off("error", handler);
    };
  }, [client]);
  const clearErrors = (0, import_react.useCallback)(() => {
    setErrors([]);
  }, []);
  return { error, errors, clearErrors };
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  PayStreamClient,
  PayStreamProvider,
  usePayStream,
  usePayStreamConnection,
  usePayStreamErrors,
  usePayStreamMessaging,
  usePayStreamMetrics,
  usePayStreamPayments,
  usePayStreamSession,
  usePayStreamSubscription
});
