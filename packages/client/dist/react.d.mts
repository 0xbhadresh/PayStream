import * as react_jsx_runtime from 'react/jsx-runtime';
import { ReactNode } from 'react';
import { a as PayStreamClientConfig, W as WalletAdapter, P as PayStreamClient } from './PayStreamClient-DnPxeDCt.mjs';
import { ConnectionState, Hex, PricingModel, ClientMetrics, PayStreamError, PaymentDetails } from '@paystream/core';
import 'eventemitter3';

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
    connect: () => Promise<void>;
    disconnect: () => Promise<void>;
    send: (data: unknown) => void;
    makePayment: (details: PaymentDetails) => Promise<void>;
}
interface PayStreamProviderProps {
    config: Omit<PayStreamClientConfig, 'wallet'>;
    wallet: WalletAdapter | null;
    autoConnect?: boolean;
    children: ReactNode;
}
declare function PayStreamProvider({ config, wallet, autoConnect, children, }: PayStreamProviderProps): react_jsx_runtime.JSX.Element;
/**
 * Main hook to access PayStream client
 */
declare function usePayStream(): PayStreamContextValue;
/**
 * Hook for connection state
 */
declare function usePayStreamConnection(): {
    state: ConnectionState;
    connected: boolean;
    paused: boolean;
    awaitingPayment: boolean;
    connect: () => Promise<void>;
    disconnect: () => Promise<void>;
};
/**
 * Hook for session info
 */
declare function usePayStreamSession(): {
    sessionId: `0x${string}` | null;
    pricing: PricingModel | null;
    balance: string;
    metrics: ClientMetrics | null;
};
/**
 * Hook for sending messages
 */
declare function usePayStreamMessaging(): {
    send: (data: unknown) => void;
    lastMessage: unknown;
    canSend: boolean;
};
/**
 * Hook for payment events
 */
declare function usePayStreamPayments(): {
    paymentRequired: PaymentDetails | null;
    isPaying: boolean;
    balance: string;
    pay: () => Promise<void>;
};
/**
 * Hook for subscribing to topics
 */
declare function usePayStreamSubscription<T = unknown>(topic: string, onMessage?: (data: T) => void): {
    messages: T[];
    lastMessage: T | null;
    clearMessages: () => void;
};
/**
 * Hook for metrics
 */
declare function usePayStreamMetrics(intervalMs?: number): ClientMetrics | null;
/**
 * Hook for errors
 */
declare function usePayStreamErrors(): {
    error: PayStreamError | null;
    errors: PayStreamError[];
    clearErrors: () => void;
};

export { PayStreamClient, PayStreamClientConfig, PayStreamProvider, WalletAdapter, usePayStream, usePayStreamConnection, usePayStreamErrors, usePayStreamMessaging, usePayStreamMetrics, usePayStreamPayments, usePayStreamSession, usePayStreamSubscription };
