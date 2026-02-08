import {
  PayStreamClient
} from "./chunk-WWMODEM4.mjs";

// src/hooks/usePayStream.tsx
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo
} from "react";
import { jsx } from "react/jsx-runtime";
var PayStreamContext = createContext(null);
function PayStreamProvider({
  config,
  wallet,
  autoConnect = false,
  children
}) {
  const [client, setClient] = useState(null);
  const [state, setState] = useState("disconnected");
  const [sessionId, setSessionId] = useState(null);
  const [balance, setBalance] = useState("0");
  const [pricing, setPricing] = useState(null);
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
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
  useEffect(() => {
    if (!client) return;
    const interval = setInterval(() => {
      setMetrics(client.getMetrics());
    }, 1e3);
    return () => clearInterval(interval);
  }, [client]);
  const connect = useCallback(async () => {
    if (!client) throw new Error("Client not initialized");
    await client.connect();
  }, [client]);
  const disconnect = useCallback(async () => {
    if (!client) return;
    await client.disconnect();
  }, [client]);
  const send = useCallback((data) => {
    if (!client) throw new Error("Client not initialized");
    client.send(data);
  }, [client]);
  const makePayment = useCallback(async (details) => {
    if (!client) throw new Error("Client not initialized");
    await client.makePayment(details);
  }, [client]);
  const value = useMemo(() => ({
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
  return /* @__PURE__ */ jsx(PayStreamContext.Provider, { value, children });
}
function usePayStream() {
  const context = useContext(PayStreamContext);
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
  const [lastMessage, setLastMessage] = useState(null);
  useEffect(() => {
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
  const [paymentRequired, setPaymentRequired] = useState(null);
  const [isPaying, setIsPaying] = useState(false);
  useEffect(() => {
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
  const pay = useCallback(async () => {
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
  const [messages, setMessages] = useState([]);
  const [lastMessage, setLastMessage] = useState(null);
  useEffect(() => {
    if (!client || !connected) return;
    const unsubscribe = client.subscribe(topic, (data) => {
      const typedData = data;
      setLastMessage(typedData);
      setMessages((prev) => [...prev, typedData]);
      onMessage?.(typedData);
    });
    return unsubscribe;
  }, [client, connected, topic, onMessage]);
  const clearMessages = useCallback(() => {
    setMessages([]);
    setLastMessage(null);
  }, []);
  return { messages, lastMessage, clearMessages };
}
function usePayStreamMetrics(intervalMs = 1e3) {
  const { client } = usePayStream();
  const [metrics, setMetrics] = useState(null);
  useEffect(() => {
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
  const [errors, setErrors] = useState([]);
  useEffect(() => {
    if (!client) return;
    const handler = (err) => {
      setErrors((prev) => [...prev, err]);
    };
    client.on("error", handler);
    return () => {
      client.off("error", handler);
    };
  }, [client]);
  const clearErrors = useCallback(() => {
    setErrors([]);
  }, []);
  return { error, errors, clearErrors };
}
export {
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
};
