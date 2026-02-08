import { EventEmitter } from 'eventemitter3';

/**
 * PayStream Core Types
 * Comprehensive type definitions for the PayStream protocol
 */
type Address = `0x${string}`;
type Hex = `0x${string}`;
type Currency = 'USDC' | 'USDT' | 'DAI' | 'ETH' | 'WETH';
type NetworkId = 'ethereum' | 'polygon' | 'base' | 'arbitrum' | 'optimism' | 'celo';
type PricingModelType = 'per-message' | 'per-minute' | 'per-byte' | 'per-token' | 'per-request' | 'session-flat';
interface PricingModel {
    /** Type of pricing model */
    model: PricingModelType;
    /** Rate per unit (in smallest denomination) */
    rate: string;
    /** Currency for payment */
    currency: Currency;
    /** Minimum units to bill */
    minUnits?: number;
    /** Billing interval in seconds (for per-minute) */
    billingInterval?: number;
    /** Tokenizer type (for per-token AI models) */
    tokenizer?: string;
    /** Grace period in seconds before pause */
    gracePeriod?: number;
}
interface PaymentDetails {
    /** Unique payment request ID */
    requestId: string;
    /** Amount required */
    amount: string;
    /** Currency */
    currency: Currency;
    /** Recipient address */
    recipient: Address;
    /** Network ID */
    networkId: NetworkId;
    /** Payment deadline (Unix timestamp) */
    deadline: number;
    /** Reason for payment */
    reason: PaymentReason;
    /** Payment options/schemes accepted */
    accepts: PaymentScheme[];
}
type PaymentReason = 'initial_payment' | 'balance_low' | 'session_renewal' | 'usage_exceeded' | 'custom';
interface PaymentScheme {
    /** Scheme identifier */
    scheme: 'nitrolite' | 'x402-exact' | 'x402-upto';
    /** Network ID */
    networkId: NetworkId;
    /** Token contract address */
    tokenAddress?: Address;
    /** Maximum amount (for upto schemes) */
    maxAmount?: string;
}
interface PaymentPayload {
    /** Payment scheme used */
    scheme: PaymentScheme;
    /** Signature */
    signature: Hex;
    /** Signed message/data */
    payload: any;
    /** Timestamp */
    timestamp: number;
}
interface PaymentReceipt {
    /** Receipt ID */
    id: string;
    /** Amount paid */
    amount: string;
    /** Currency */
    currency: Currency;
    /** Transaction hash (if settled on-chain) */
    txHash?: Hex;
    /** Timestamp */
    timestamp: number;
    /** Status */
    status: 'verified' | 'settled' | 'failed';
}
interface ChannelConfig {
    /** Channel ID */
    channelId?: Hex;
    /** ClearNode WebSocket URL */
    clearNodeUrl: string;
    /** Supported networks */
    networks: NetworkId[];
    /** Auto create channel if none exists */
    autoCreate: boolean;
    /** Initial deposit amount */
    initialDeposit?: string;
    /** Deposit currency */
    depositCurrency?: Currency;
}
interface ChannelState {
    /** Channel ID */
    channelId: Hex;
    /** Channel status */
    status: ChannelStatus;
    /** Participants */
    participants: Address[];
    /** Current allocations */
    allocations: ChannelAllocation[];
    /** Current turn number */
    turnNumber: bigint;
    /** Challenge deadline (if challenged) */
    challengeDeadline?: number;
}
type ChannelStatus = 'opening' | 'open' | 'challenging' | 'closing' | 'closed';
interface ChannelAllocation {
    /** Participant address */
    participant: Address;
    /** Asset type/address */
    asset: Currency | Address;
    /** Amount allocated */
    amount: string;
}
interface AppSessionConfig {
    /** Application protocol identifier */
    protocol: string;
    /** Participant addresses */
    participants: Address[];
    /** Weight distribution for consensus */
    weights: number[];
    /** Required consensus percentage */
    quorum: number;
    /** Challenge period in blocks */
    challenge: number;
    /** Unique nonce */
    nonce: number;
}
interface AppSession {
    /** Application session ID */
    id: Hex;
    /** Session status */
    status: AppSessionStatus;
    /** Creation timestamp */
    createdAt: number;
    /** Configuration */
    config: AppSessionConfig;
    /** Current allocations */
    allocations: ChannelAllocation[];
    /** Messages processed */
    messageCount: number;
    /** Total value transferred */
    totalTransferred: string;
}
type AppSessionStatus = 'pending' | 'open' | 'paused' | 'closing' | 'closed';
type MessageType = 'DATA' | 'PAYMENT' | 'CONTROL' | 'ERROR' | 'PING' | 'PONG';
interface PayStreamMessage<T = unknown> {
    /** Message type */
    type: MessageType;
    /** Unique message ID */
    id: string;
    /** Timestamp (Unix ms) */
    timestamp: number;
    /** Message sequence number */
    seq?: number;
    /** Payload */
    payload: PayStreamPayload<T>;
    /** Nitrolite signatures */
    sig?: Hex[];
}
interface PayStreamPayload<T = unknown> {
    /** Action/method name */
    action: string;
    /** Action data */
    data: T;
}
type ControlAction = 'SESSION_START' | 'SESSION_END' | 'SESSION_PAUSE' | 'SESSION_RESUME' | 'STREAM_PAUSE' | 'STREAM_RESUME' | 'BALANCE_UPDATE' | 'METRICS' | 'HEARTBEAT';
interface SessionStartData {
    appSessionId: Hex;
    pricing: PricingModel;
    initialBalance: string;
    estimatedDuration?: number;
}
interface SessionEndData {
    reason: 'completed' | 'timeout' | 'payment_failed' | 'user_closed' | 'error';
    finalBalance: string;
    totalSpent: string;
    messageCount: number;
    duration: number;
}
interface BalanceUpdateData {
    currentBalance: string;
    totalSpent: string;
    lowBalanceThreshold: string;
    isLow: boolean;
}
type PaymentAction = 'PAYMENT_REQUIRED' | 'PAYMENT_SIGNATURE' | 'PAYMENT_VERIFIED' | 'PAYMENT_SETTLED' | 'PAYMENT_FAILED';
interface PaymentRequiredData {
    details: PaymentDetails;
    currentBalance: string;
    reason: PaymentReason;
    gracePeriodRemaining?: number;
}
interface PaymentSignatureData {
    payload: PaymentPayload;
    requestId: string;
}
interface PaymentVerifiedData {
    requestId: string;
    amount: string;
    newBalance: string;
}
interface PaymentSettledData {
    receipt: PaymentReceipt;
    newBalance: string;
}
type ConnectionState = 'disconnected' | 'connecting' | 'awaiting_payment' | 'authenticating' | 'active' | 'paused' | 'closing' | 'closed' | 'error';
interface ConnectionInfo {
    /** Current state */
    state: ConnectionState;
    /** Server URL */
    url: string;
    /** Connection ID */
    connectionId?: string;
    /** Session ID */
    sessionId?: Hex;
    /** Connected at timestamp */
    connectedAt?: number;
    /** Last activity timestamp */
    lastActivity?: number;
    /** Reconnection attempts */
    reconnectAttempts: number;
}
type PayStreamErrorCode = 'CONNECTION_FAILED' | 'AUTHENTICATION_FAILED' | 'PAYMENT_REQUIRED' | 'PAYMENT_FAILED' | 'PAYMENT_TIMEOUT' | 'SESSION_EXPIRED' | 'CHANNEL_ERROR' | 'INVALID_MESSAGE' | 'RATE_LIMITED' | 'SERVER_ERROR' | 'NETWORK_ERROR';
interface PayStreamError {
    /** Error code */
    code: PayStreamErrorCode;
    /** Human readable message */
    message: string;
    /** Additional details */
    details?: Record<string, unknown>;
    /** Timestamp */
    timestamp: number;
    /** Is recoverable */
    recoverable: boolean;
    /** Suggested action */
    action?: string;
}
interface ClientMetrics {
    /** Messages received */
    messagesReceived: number;
    /** Messages sent */
    messagesSent: number;
    /** Bytes received */
    bytesReceived: number;
    /** Bytes sent */
    bytesSent: number;
    /** Total spent (in currency smallest unit) */
    totalSpent: string;
    /** Current balance */
    currentBalance: string;
    /** Session duration in seconds */
    sessionDuration: number;
    /** Average latency in ms */
    averageLatency: number;
    /** Payments made */
    paymentsMade: number;
}
interface ServerMetrics {
    /** Active sessions count */
    activeSessions: number;
    /** Total sessions served */
    totalSessions: number;
    /** Total revenue */
    totalRevenue: string;
    /** Revenue by currency */
    revenueByCurrency: Record<Currency, string>;
    /** Average session duration */
    averageSessionDuration: number;
    /** Messages per second */
    messagesPerSecond: number;
    /** Payments processed */
    paymentsProcessed: number;
    /** Failed payments */
    failedPayments: number;
}
interface PayStreamEvents {
    'connect': () => void;
    'disconnect': (reason: string) => void;
    'reconnecting': (attempt: number) => void;
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;
    'session:start': (session: AppSession) => void;
    'session:end': (data: SessionEndData) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;
    'payment:required': (details: PaymentDetails) => void;
    'payment:verified': (data: PaymentVerifiedData) => void;
    'payment:settled': (receipt: PaymentReceipt) => void;
    'payment:failed': (error: PayStreamError) => void;
    'balance:update': (data: BalanceUpdateData) => void;
    'balance:low': (balance: string, threshold: string) => void;
    'message': (message: PayStreamMessage) => void;
    'data': (data: unknown) => void;
    'error': (error: PayStreamError) => void;
    'metrics': (metrics: ClientMetrics) => void;
}
interface BaseConfig {
    /** Debug mode */
    debug?: boolean;
    /** Logger instance */
    logger?: Logger;
    /** Timeout settings */
    timeouts?: TimeoutConfig;
}
interface TimeoutConfig {
    /** Connection timeout in ms */
    connection: number;
    /** Authentication timeout in ms */
    authentication: number;
    /** Payment timeout in ms */
    payment: number;
    /** Request timeout in ms */
    request: number;
    /** Heartbeat interval in ms */
    heartbeat: number;
}
interface Logger {
    debug: (message: string, ...args: unknown[]) => void;
    info: (message: string, ...args: unknown[]) => void;
    warn: (message: string, ...args: unknown[]) => void;
    error: (message: string, ...args: unknown[]) => void;
}
declare const DEFAULT_TIMEOUTS: TimeoutConfig;
type DeepPartial<T> = {
    [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};
type EventHandler<T extends keyof PayStreamEvents> = PayStreamEvents[T];
interface Disposable {
    dispose(): void;
}

/**
 * Nitrolite Channel Manager
 * Handles state channel lifecycle and communication with ClearNode
 */

interface NitroliteChannelEvents {
    'connected': () => void;
    'disconnected': (reason: string) => void;
    'authenticated': (jwtToken: string) => void;
    'auth:challenge': (challenge: string) => void;
    'channel:update': (state: ChannelState) => void;
    'session:created': (session: AppSession) => void;
    'session:closed': (sessionId: Hex) => void;
    'message': (method: string, params: unknown) => void;
    'error': (error: Error) => void;
}
interface MessageSigner {
    signMessage: (message: string) => Promise<Hex>;
    signTypedData: (domain: any, types: any, message: any) => Promise<Hex>;
    address: Address;
}
declare class NitroliteChannel extends EventEmitter<NitroliteChannelEvents> {
    private ws;
    private config;
    private signer;
    private logger;
    private isConnected;
    private isAuthenticated;
    private jwtToken;
    private channelState;
    private sessions;
    private reconnectAttempts;
    private maxReconnectAttempts;
    private reconnectInterval;
    private pendingRequests;
    private requestCounter;
    constructor(config: ChannelConfig, signer: MessageSigner, logger?: Logger);
    connect(): Promise<void>;
    disconnect(): void;
    private attemptReconnect;
    private sendAuthRequest;
    private createAuthRequestMessage;
    private handleAuthChallenge;
    private handleMessage;
    private handleResponse;
    private handleRequest;
    createAppSession(counterparty: Address, amount: string, asset?: Currency): Promise<AppSession>;
    closeAppSession(sessionId: Hex): Promise<void>;
    getSession(sessionId: Hex): AppSession | undefined;
    getAllSessions(): AppSession[];
    getChannelInfo(): Promise<ChannelState | null>;
    sendPayment(sessionId: Hex, recipient: Address, amount: string, asset?: Currency): Promise<void>;
    private send;
    private nextRequestId;
    private handleSessionCreated;
    private handleSessionClosed;
    private handleChannelUpdate;
    private createSessionFromResponse;
    get connected(): boolean;
    get authenticated(): boolean;
    get channel(): ChannelState | null;
}

/**
 * Payment Gate
 * Manages payment requirements and validation for WebSocket sessions
 */

interface PaymentGateEvents {
    'payment:required': (details: PaymentDetails) => void;
    'payment:received': (payload: PaymentPayload) => void;
    'payment:verified': (requestId: string, amount: string) => void;
    'payment:settled': (receipt: PaymentReceipt) => void;
    'payment:failed': (requestId: string, reason: string) => void;
    'balance:update': (balance: string, spent: string) => void;
    'balance:low': (balance: string, threshold: string) => void;
    'balance:depleted': () => void;
}
interface PaymentGateConfig {
    /** Pricing model */
    pricing: PricingModel;
    /** Recipient address for payments */
    recipient: Address;
    /** Supported networks */
    networks: NetworkId[];
    /** Low balance threshold */
    lowBalanceThreshold: string;
    /** Grace period before pausing (seconds) */
    gracePeriod: number;
    /** x402 Facilitator URL (optional) */
    facilitatorUrl?: string;
    /** Logger */
    logger?: Logger;
}
interface PaymentRequest {
    id: string;
    details: PaymentDetails;
    createdAt: number;
    status: 'pending' | 'verified' | 'settled' | 'failed' | 'expired';
    payload?: PaymentPayload;
    receipt?: PaymentReceipt;
}
declare class PaymentGate extends EventEmitter<PaymentGateEvents> {
    private config;
    private logger;
    private currentBalance;
    private totalSpent;
    private totalReceived;
    private paymentRequests;
    private usageCounter;
    private sessionStartTime;
    private billingTimer;
    private gracePeriodTimer;
    constructor(config: PaymentGateConfig);
    start(initialBalance: string): void;
    stop(): void;
    /**
     * Record usage and deduct from balance
     */
    recordUsage(units?: number): {
        charged: string;
        newBalance: string;
        needsPayment: boolean;
    };
    /**
     * Record message and charge accordingly
     */
    recordMessage(byteSize: number): ReturnType<typeof this.recordUsage>;
    /**
     * Record token usage (for AI models)
     */
    recordTokens(tokenCount: number): ReturnType<typeof this.recordUsage>;
    private startBillingCycle;
    /**
     * Create a payment request
     */
    requestPayment(reason?: PaymentReason, amount?: string): PaymentDetails;
    /**
     * Process received payment
     */
    processPayment(payload: PaymentPayload): Promise<boolean>;
    private verifyPayment;
    private verifyNitrolitePayment;
    private verifyX402Payment;
    private settlePayment;
    private startGracePeriod;
    private clearGracePeriod;
    private generateRequestId;
    private calculateRequiredAmount;
    private getAcceptedSchemes;
    private findMatchingRequest;
    private parseAmount;
    getBalance(): string;
    getTotalSpent(): string;
    getTotalReceived(): string;
    getUsageCount(): number;
    getSessionDuration(): number;
    getPendingRequests(): PaymentRequest[];
}

/**
 * x402 Handler
 * Implements the x402 HTTP payment protocol for PayStream
 * Reference: https://docs.x402.org/introduction
 */

interface X402PaymentRequired {
    /** HTTP status */
    status: 402;
    /** Payment options accepted */
    accepts: X402PaymentOption[];
    /** Error message */
    error?: string;
    /** x402 protocol version */
    version: string;
}
interface X402PaymentOption {
    /** Payment scheme */
    scheme: 'exact' | 'upto';
    /** Network identifier (e.g., 'base', 'ethereum') */
    network: string;
    /** Maximum payment amount (in smallest unit) */
    maxAmountRequired: string;
    /** Resource description */
    resource: string;
    /** Payment recipient */
    payTo: Address;
    /** Valid until (Unix timestamp) */
    maxTimeoutSeconds: number;
    /** Additional metadata */
    extra?: Record<string, unknown>;
}
interface X402PaymentSignature {
    /** Scheme used */
    scheme: 'exact' | 'upto';
    /** Network */
    network: string;
    /** Amount being paid */
    amount: string;
    /** Recipient */
    payTo: Address;
    /** Resource identifier */
    resource: string;
    /** Nonce */
    nonce: string;
    /** Valid until */
    validUntil: number;
    /** EIP-712 or raw signature */
    signature: Hex;
    /** Payer address */
    payer: Address;
}
interface X402SettlementResponse {
    /** Success status */
    success: boolean;
    /** Transaction hash */
    transactionHash?: Hex;
    /** Receipt ID */
    receiptId?: string;
    /** Error message */
    error?: string;
}
interface X402HandlerConfig {
    /** Facilitator endpoint URL */
    facilitatorUrl: string;
    /** Recipient address */
    recipient: Address;
    /** Supported networks */
    networks: NetworkId[];
    /** Supported currencies */
    currencies: Currency[];
    /** x402 protocol version */
    version?: string;
    /** Logger */
    logger?: Logger;
}
declare class X402Handler {
    private config;
    private logger;
    constructor(config: X402HandlerConfig);
    /**
     * Create a 402 Payment Required response
     */
    createPaymentRequired(amount: string, resource: string, timeoutSeconds?: number): X402PaymentRequired;
    /**
     * Create HTTP headers for 402 response
     */
    createPaymentRequiredHeaders(amount: string, resource: string): Record<string, string>;
    /**
     * Parse payment signature from request header
     */
    parsePaymentSignature(header: string): X402PaymentSignature | null;
    /**
     * Verify payment signature with facilitator
     */
    verifyPayment(signature: X402PaymentSignature, expectedAmount: string, expectedResource: string): Promise<{
        valid: boolean;
        error?: string;
    }>;
    /**
     * Settle payment with facilitator
     */
    settlePayment(signature: X402PaymentSignature): Promise<X402SettlementResponse>;
    /**
     * Create a payment signature for x402
     */
    createPaymentSignature(signer: {
        signTypedData: (domain: any, types: any, message: any) => Promise<Hex>;
        address: Address;
    }, option: X402PaymentOption, amount?: string): Promise<X402PaymentSignature>;
    /**
     * Encode payment signature for HTTP header
     */
    encodePaymentSignature(signature: X402PaymentSignature): string;
    /**
     * Convert PayStream PaymentDetails to x402 options
     */
    paymentDetailsToX402(details: PaymentDetails): X402PaymentOption[];
    /**
     * Convert x402 signature to PayStream PaymentPayload
     */
    x402ToPaymentPayload(signature: X402PaymentSignature): PaymentPayload;
    private generateNonce;
    private networkToX402Network;
    private x402NetworkToNetwork;
    private networkToChainId;
    /**
     * Create middleware function for Express/Fastify
     */
    createMiddleware(options: {
        getAmount: (req: any) => string;
        getResource: (req: any) => string;
    }): (req: any, res: any, next: () => void) => Promise<void>;
}

/**
 * PayStream Socket
 * Core WebSocket implementation with payment integration
 */

interface PayStreamSocketEvents {
    'open': () => void;
    'close': (code: number, reason: string) => void;
    'error': (error: PayStreamError) => void;
    'reconnecting': (attempt: number) => void;
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;
    'message': (message: PayStreamMessage) => void;
    'data': (data: unknown) => void;
    'payment': (message: PayStreamMessage) => void;
    'control': (message: PayStreamMessage) => void;
    'payment:required': (details: PaymentDetails) => void;
    'session:start': (sessionId: Hex, pricing: PricingModel) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;
    'session:end': (reason: string) => void;
}
interface PayStreamSocketConfig {
    /** Server URL */
    url: string;
    /** Auto reconnect on disconnect */
    autoReconnect: boolean;
    /** Max reconnection attempts */
    maxReconnectAttempts: number;
    /** Reconnection interval (ms) */
    reconnectInterval: number;
    /** Heartbeat interval (ms) */
    heartbeatInterval: number;
    /** Connection timeout (ms) */
    connectionTimeout: number;
    /** Protocol subprotocols */
    protocols?: string[];
    /** Logger */
    logger?: Logger;
}
declare class PayStreamSocket extends EventEmitter<PayStreamSocketEvents> {
    private config;
    private logger;
    private ws;
    private state;
    private info;
    private reconnectAttempts;
    private reconnectTimer;
    private heartbeatTimer;
    private connectionTimer;
    private messageQueue;
    private messageCounter;
    private sequenceNumber;
    constructor(config: PayStreamSocketConfig);
    connect(): Promise<void>;
    disconnect(code?: number, reason?: string): void;
    send(type: MessageType, action: string, data: unknown): string;
    sendData(data: unknown): string;
    sendPayment(action: string, data: unknown): string;
    sendControl(action: string, data: unknown): string;
    private sendRaw;
    private handleMessage;
    private handlePaymentMessage;
    private handleControlMessage;
    private handleErrorMessage;
    private handleOpen;
    private handleClose;
    private handleError;
    private scheduleReconnect;
    private startHeartbeat;
    private sendPing;
    private sendPong;
    private setState;
    getState(): ConnectionState;
    getInfo(): ConnectionInfo;
    isConnected(): boolean;
    isPaused(): boolean;
    isAwaitingPayment(): boolean;
    private createMessage;
    private nextMessageId;
    private createError;
    private flushMessageQueue;
    private clearTimers;
    private clearConnectionTimer;
    dispose(): void;
}

/**
 * Resolve an Ethereum address to an ENS name
 */
declare function resolveENSName(address: string): Promise<string | null>;
/**
 * Resolve an ENS name to an Ethereum address
 */
declare function resolveENSAddress(name: string): Promise<string | null>;

/**
 * PayStream Core
 * Dynamic WebSocket Protocol with Nitrolite Payment Channels
 *
 * @packageDocumentation
 */

declare const VERSION = "1.0.0";

export { type Address, type AppSession, type AppSessionConfig, type AppSessionStatus, type BalanceUpdateData, type BaseConfig, type ChannelAllocation, type ChannelConfig, type ChannelState, type ChannelStatus, type ClientMetrics, type ConnectionInfo, type ConnectionState, type ControlAction, type Currency, DEFAULT_TIMEOUTS, type DeepPartial, type Disposable, type EventHandler, type Hex, type Logger, type MessageType, type NetworkId, NitroliteChannel, type PayStreamError, type PayStreamErrorCode, type PayStreamEvents, type PayStreamMessage, type PayStreamPayload, PayStreamSocket, type PayStreamSocketConfig, type PaymentAction, type PaymentDetails, PaymentGate, type PaymentGateConfig, type PaymentPayload, type PaymentReason, type PaymentReceipt, type PaymentRequiredData, type PaymentScheme, type PaymentSettledData, type PaymentSignatureData, type PaymentVerifiedData, type PricingModel, type PricingModelType, type ServerMetrics, type SessionEndData, type SessionStartData, type TimeoutConfig, VERSION, X402Handler, type X402HandlerConfig, type X402PaymentOption, type X402PaymentRequired, type X402PaymentSignature, type X402SettlementResponse, resolveENSAddress, resolveENSName };
