import { EventEmitter } from 'eventemitter3';
import { ConnectionState, Hex, PricingModel, SessionEndData, PaymentDetails, PayStreamError, BalanceUpdateData, Address, Currency, NetworkId, TimeoutConfig, Logger, ClientMetrics } from '@paystream/core';

/**
 * PayStream Client
 * High-level client SDK for consuming PayStream-enabled services
 */

interface WalletAdapter {
    /** Wallet address */
    address: Address;
    /** Sign a message */
    signMessage: (message: string) => Promise<Hex>;
    /** Sign EIP-712 typed data */
    signTypedData: (domain: any, types: any, message: any) => Promise<Hex>;
    /** Get chain ID */
    getChainId: () => Promise<number>;
}
interface PayStreamClientConfig {
    /** Server WebSocket URL */
    serverUrl: string;
    /** Wallet adapter */
    wallet: WalletAdapter;
    /** Maximum amount to spend (in currency) */
    maxSpend: string;
    /** Spend currency */
    currency?: Currency;
    /** Auto approve payments up to maxSpend */
    autoApprove?: boolean;
    /** Low balance threshold for warning */
    lowBalanceThreshold?: string;
    /** Auto reconnect on disconnect */
    autoReconnect?: boolean;
    /** Max reconnection attempts */
    maxReconnectAttempts?: number;
    /** Existing Nitrolite channel ID */
    channelId?: Hex;
    /** ClearNode URL (for Nitrolite) */
    clearNodeUrl?: string;
    /** Network ID */
    networkId?: NetworkId;
    /** x402 Facilitator URL */
    facilitatorUrl?: string;
    /** Timeouts */
    timeouts?: Partial<TimeoutConfig>;
    /** Logger */
    logger?: Logger;
    /** Debug mode */
    debug?: boolean;
}
interface PayStreamClientEvents {
    'connect': () => void;
    'disconnect': (reason: string) => void;
    'reconnecting': (attempt: number) => void;
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;
    'session:start': (sessionId: Hex, pricing: PricingModel) => void;
    'session:end': (data: SessionEndData) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;
    'payment:required': (details: PaymentDetails) => void;
    'payment:pending': (amount: string) => void;
    'payment:success': (amount: string) => void;
    'payment:failed': (error: PayStreamError) => void;
    'balance:update': (data: BalanceUpdateData) => void;
    'balance:low': (balance: string, threshold: string) => void;
    'message': (data: unknown) => void;
    'error': (error: PayStreamError) => void;
}
declare class PayStreamClient extends EventEmitter<PayStreamClientEvents> {
    private config;
    private logger;
    private timeouts;
    private socket;
    private channel;
    private x402;
    private sessionId;
    private pricing;
    private currentBalance;
    private totalSpent;
    private approvedSpend;
    private metrics;
    private sessionStartTime;
    private latencies;
    constructor(config: PayStreamClientConfig);
    connect(): Promise<void>;
    disconnect(): Promise<void>;
    private initializeChannel;
    /**
     * Send data to the server
     */
    send(data: unknown): void;
    /**
     * Subscribe to a topic/channel
     */
    subscribe(topic: string, handler: (data: unknown) => void): () => void;
    private handlePaymentRequired;
    private canAutoApprove;
    /**
     * Make a payment (called automatically or manually)
     */
    makePayment(details: PaymentDetails): Promise<void>;
    private selectPaymentScheme;
    private setupSocketEvents;
    getMetrics(): ClientMetrics;
    private calculateFinalMetrics;
    recordLatency(ms: number): void;
    get connected(): boolean;
    get paused(): boolean;
    get awaitingPayment(): boolean;
    get balance(): string;
    get spent(): string;
    get session(): Hex | null;
    get state(): ConnectionState;
    dispose(): void;
}

export { PayStreamClient as P, type WalletAdapter as W, type PayStreamClientConfig as a, type PayStreamClientEvents as b };
