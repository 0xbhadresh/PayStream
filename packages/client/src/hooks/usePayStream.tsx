/**
 * React Hooks for PayStream Client
 */

import {
    createContext,
    useContext,
    useEffect,
    useState,
    useCallback,
    useMemo,
    useRef,
    type ReactNode,
} from 'react';
import { PayStreamClient, type PayStreamClientConfig, type WalletAdapter } from '../PayStreamClient';
import type {
    ConnectionState,
    ClientMetrics,
    PaymentDetails,
    PricingModel,
    PayStreamError,
    SessionEndData,
    BalanceUpdateData,
    Hex,
} from '@paystream/core';

// ============================================================================
// Context
// ============================================================================

interface PayStreamContextValue {
    client: PayStreamClient | null;
    state: ConnectionState;
    connected: boolean;
    paused: boolean;
    awaitingPayment: boolean;
    sessionId: Hex | null;
    balance: string;
    pricing: PricingModel | null;
    metrics: ClientMetrics | null;
    error: PayStreamError | null;

    // Actions
    connect: () => Promise<void>;
    disconnect: () => Promise<void>;
    send: (data: unknown) => void;
    makePayment: (details: PaymentDetails) => Promise<void>;
}

const PayStreamContext = createContext<PayStreamContextValue | null>(null);

// ============================================================================
// Provider
// ============================================================================

interface PayStreamProviderProps {
    config: Omit<PayStreamClientConfig, 'wallet'>;
    wallet: WalletAdapter | null;
    autoConnect?: boolean;
    children: ReactNode;
}

export function PayStreamProvider({
    config,
    wallet,
    autoConnect = false,
    children,
}: PayStreamProviderProps) {
    const [client, setClient] = useState<PayStreamClient | null>(null);
    const [state, setState] = useState<ConnectionState>('disconnected');
    const [sessionId, setSessionId] = useState<Hex | null>(null);
    const [balance, setBalance] = useState('0');
    const [pricing, setPricing] = useState<PricingModel | null>(null);
    const [metrics, setMetrics] = useState<ClientMetrics | null>(null);
    const [error, setError] = useState<PayStreamError | null>(null);

    // Initialize client when wallet is available
    useEffect(() => {
        if (!wallet) {
            setClient(null);
            return;
        }

        const newClient = new PayStreamClient({
            ...config,
            wallet,
        });

        // Set up event listeners
        newClient.on('state:change', (newState) => {
            setState(newState);
        });

        newClient.on('session:start', (id, pricingModel) => {
            setSessionId(id);
            setPricing(pricingModel);
        });

        newClient.on('session:end', () => {
            setSessionId(null);
            setPricing(null);
        });

        newClient.on('balance:update', (data: BalanceUpdateData) => {
            setBalance(data.currentBalance);
        });

        newClient.on('error', (err) => {
            setError(err);
        });

        setClient(newClient);

        // Auto connect if enabled
        if (autoConnect) {
            newClient.connect().catch((err) => {
                console.error('Auto-connect failed:', err);
            });
        }

        return () => {
            newClient.dispose();
        };
    }, [wallet, JSON.stringify(config), autoConnect]);

    // Update metrics periodically
    useEffect(() => {
        if (!client) return;

        const interval = setInterval(() => {
            setMetrics(client.getMetrics());
        }, 1000);

        return () => clearInterval(interval);
    }, [client]);

    // Actions
    const connect = useCallback(async () => {
        if (!client) throw new Error('Client not initialized');
        await client.connect();
    }, [client]);

    const disconnect = useCallback(async () => {
        if (!client) return;
        await client.disconnect();
    }, [client]);

    const send = useCallback((data: unknown) => {
        if (!client) throw new Error('Client not initialized');
        client.send(data);
    }, [client]);

    const makePayment = useCallback(async (details: PaymentDetails) => {
        if (!client) throw new Error('Client not initialized');
        await client.makePayment(details);
    }, [client]);

    const value = useMemo<PayStreamContextValue>(() => ({
        client,
        state,
        connected: state === 'active',
        paused: state === 'paused',
        awaitingPayment: state === 'awaiting_payment',
        sessionId,
        balance,
        pricing,
        metrics,
        error,
        connect,
        disconnect,
        send,
        makePayment,
    }), [client, state, sessionId, balance, pricing, metrics, error, connect, disconnect, send, makePayment]);

    return (
        <PayStreamContext.Provider value={value}>
            {children}
        </PayStreamContext.Provider>
    );
}

// ============================================================================
// Hooks
// ============================================================================

/**
 * Main hook to access PayStream client
 */
export function usePayStream() {
    const context = useContext(PayStreamContext);
    if (!context) {
        throw new Error('usePayStream must be used within a PayStreamProvider');
    }
    return context;
}

/**
 * Hook for connection state
 */
export function usePayStreamConnection() {
    const { state, connected, paused, awaitingPayment, connect, disconnect } = usePayStream();
    return { state, connected, paused, awaitingPayment, connect, disconnect };
}

/**
 * Hook for session info
 */
export function usePayStreamSession() {
    const { sessionId, pricing, balance, metrics } = usePayStream();
    return { sessionId, pricing, balance, metrics };
}

/**
 * Hook for sending messages
 */
export function usePayStreamMessaging() {
    const { client, send, connected } = usePayStream();
    const [lastMessage, setLastMessage] = useState<unknown>(null);

    useEffect(() => {
        if (!client) return;

        const handler = (data: unknown) => {
            setLastMessage(data);
        };

        client.on('message', handler);
        return () => {
            client.off('message', handler);
        };
    }, [client]);

    return { send, lastMessage, canSend: connected };
}

/**
 * Hook for payment events
 */
export function usePayStreamPayments() {
    const { client, balance, makePayment } = usePayStream();
    const [paymentRequired, setPaymentRequired] = useState<PaymentDetails | null>(null);
    const [isPaying, setIsPaying] = useState(false);

    useEffect(() => {
        if (!client) return;

        const handleRequired = (details: PaymentDetails) => {
            setPaymentRequired(details);
        };

        const handleSuccess = () => {
            setPaymentRequired(null);
            setIsPaying(false);
        };

        const handleFailed = () => {
            setIsPaying(false);
        };

        client.on('payment:required', handleRequired);
        client.on('payment:success', handleSuccess);
        client.on('payment:failed', handleFailed);

        return () => {
            client.off('payment:required', handleRequired);
            client.off('payment:success', handleSuccess);
            client.off('payment:failed', handleFailed);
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

/**
 * Hook for subscribing to topics
 */
export function usePayStreamSubscription<T = unknown>(
    topic: string,
    onMessage?: (data: T) => void
) {
    const { client, connected } = usePayStream();
    const [messages, setMessages] = useState<T[]>([]);
    const [lastMessage, setLastMessage] = useState<T | null>(null);

    useEffect(() => {
        if (!client || !connected) return;

        const unsubscribe = client.subscribe(topic, (data) => {
            const typedData = data as T;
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

/**
 * Hook for metrics
 */
export function usePayStreamMetrics(intervalMs = 1000) {
    const { client } = usePayStream();
    const [metrics, setMetrics] = useState<ClientMetrics | null>(null);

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

/**
 * Hook for errors
 */
export function usePayStreamErrors() {
    const { client, error } = usePayStream();
    const [errors, setErrors] = useState<PayStreamError[]>([]);

    useEffect(() => {
        if (!client) return;

        const handler = (err: PayStreamError) => {
            setErrors((prev) => [...prev, err]);
        };

        client.on('error', handler);
        return () => {
            client.off('error', handler);
        };
    }, [client]);

    const clearErrors = useCallback(() => {
        setErrors([]);
    }, []);

    return { error, errors, clearErrors };
}
