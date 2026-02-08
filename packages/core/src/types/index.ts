/**
 * PayStream Core Types
 * Comprehensive type definitions for the PayStream protocol
 */

// ============================================================================
// Base Types
// ============================================================================

export type Address = `0x${string}`;
export type Hex = `0x${string}`;

export type Currency = 'USDC' | 'USDT' | 'DAI' | 'ETH' | 'WETH';

export type NetworkId =
    | 'ethereum'
    | 'polygon'
    | 'base'
    | 'arbitrum'
    | 'optimism'
    | 'celo';

// ============================================================================
// Payment Models
// ============================================================================

export type PricingModelType =
    | 'per-message'
    | 'per-minute'
    | 'per-byte'
    | 'per-token'
    | 'per-request'
    | 'session-flat';

export interface PricingModel {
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

export interface PaymentDetails {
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

export type PaymentReason =
    | 'initial_payment'
    | 'balance_low'
    | 'session_renewal'
    | 'usage_exceeded'
    | 'custom';

export interface PaymentScheme {
    /** Scheme identifier */
    scheme: 'nitrolite' | 'x402-exact' | 'x402-upto';

    /** Network ID */
    networkId: NetworkId;

    /** Token contract address */
    tokenAddress?: Address;

    /** Maximum amount (for upto schemes) */
    maxAmount?: string;
}

export interface PaymentPayload {
    /** Payment scheme used */
    scheme: PaymentScheme;

    /** Signature */
    signature: Hex;

    /** Signed message/data */
    payload: any;

    /** Timestamp */
    timestamp: number;
}

export interface PaymentReceipt {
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

// ============================================================================
// Channel Types (Nitrolite)
// ============================================================================

export interface ChannelConfig {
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

export interface ChannelState {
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

export type ChannelStatus =
    | 'opening'
    | 'open'
    | 'challenging'
    | 'closing'
    | 'closed';

export interface ChannelAllocation {
    /** Participant address */
    participant: Address;

    /** Asset type/address */
    asset: Currency | Address;

    /** Amount allocated */
    amount: string;
}

// ============================================================================
// Application Session Types
// ============================================================================

export interface AppSessionConfig {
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

export interface AppSession {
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

export type AppSessionStatus =
    | 'pending'
    | 'open'
    | 'paused'
    | 'closing'
    | 'closed';

// ============================================================================
// WebSocket Message Types
// ============================================================================

export type MessageType =
    | 'DATA'
    | 'PAYMENT'
    | 'CONTROL'
    | 'ERROR'
    | 'PING'
    | 'PONG';

export interface PayStreamMessage<T = unknown> {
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

export interface PayStreamPayload<T = unknown> {
    /** Action/method name */
    action: string;

    /** Action data */
    data: T;
}

// ============================================================================
// Control Message Actions
// ============================================================================

export type ControlAction =
    | 'SESSION_START'
    | 'SESSION_END'
    | 'SESSION_PAUSE'
    | 'SESSION_RESUME'
    | 'STREAM_PAUSE'
    | 'STREAM_RESUME'
    | 'BALANCE_UPDATE'
    | 'METRICS'
    | 'HEARTBEAT';

export interface SessionStartData {
    appSessionId: Hex;
    pricing: PricingModel;
    initialBalance: string;
    estimatedDuration?: number;
}

export interface SessionEndData {
    reason: 'completed' | 'timeout' | 'payment_failed' | 'user_closed' | 'error';
    finalBalance: string;
    totalSpent: string;
    messageCount: number;
    duration: number;
}

export interface BalanceUpdateData {
    currentBalance: string;
    totalSpent: string;
    lowBalanceThreshold: string;
    isLow: boolean;
}

// ============================================================================
// Payment Message Actions
// ============================================================================

export type PaymentAction =
    | 'PAYMENT_REQUIRED'
    | 'PAYMENT_SIGNATURE'
    | 'PAYMENT_VERIFIED'
    | 'PAYMENT_SETTLED'
    | 'PAYMENT_FAILED';

export interface PaymentRequiredData {
    details: PaymentDetails;
    currentBalance: string;
    reason: PaymentReason;
    gracePeriodRemaining?: number;
}

export interface PaymentSignatureData {
    payload: PaymentPayload;
    requestId: string;
}

export interface PaymentVerifiedData {
    requestId: string;
    amount: string;
    newBalance: string;
}

export interface PaymentSettledData {
    receipt: PaymentReceipt;
    newBalance: string;
}

// ============================================================================
// Connection State Types
// ============================================================================

export type ConnectionState =
    | 'disconnected'
    | 'connecting'
    | 'awaiting_payment'
    | 'authenticating'
    | 'active'
    | 'paused'
    | 'closing'
    | 'closed'
    | 'error';

export interface ConnectionInfo {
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

// ============================================================================
// Error Types
// ============================================================================

export type PayStreamErrorCode =
    | 'CONNECTION_FAILED'
    | 'AUTHENTICATION_FAILED'
    | 'PAYMENT_REQUIRED'
    | 'PAYMENT_FAILED'
    | 'PAYMENT_TIMEOUT'
    | 'SESSION_EXPIRED'
    | 'CHANNEL_ERROR'
    | 'INVALID_MESSAGE'
    | 'RATE_LIMITED'
    | 'SERVER_ERROR'
    | 'NETWORK_ERROR';

export interface PayStreamError {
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

// ============================================================================
// Metrics Types
// ============================================================================

export interface ClientMetrics {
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

export interface ServerMetrics {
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

// ============================================================================
// Event Types
// ============================================================================

export interface PayStreamEvents {
    // Connection events
    'connect': () => void;
    'disconnect': (reason: string) => void;
    'reconnecting': (attempt: number) => void;
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;

    // Session events
    'session:start': (session: AppSession) => void;
    'session:end': (data: SessionEndData) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;

    // Payment events
    'payment:required': (details: PaymentDetails) => void;
    'payment:verified': (data: PaymentVerifiedData) => void;
    'payment:settled': (receipt: PaymentReceipt) => void;
    'payment:failed': (error: PayStreamError) => void;

    // Balance events
    'balance:update': (data: BalanceUpdateData) => void;
    'balance:low': (balance: string, threshold: string) => void;

    // Message events
    'message': (message: PayStreamMessage) => void;
    'data': (data: unknown) => void;

    // Error events
    'error': (error: PayStreamError) => void;

    // Metrics events
    'metrics': (metrics: ClientMetrics) => void;
}

// ============================================================================
// Configuration Types
// ============================================================================

export interface BaseConfig {
    /** Debug mode */
    debug?: boolean;

    /** Logger instance */
    logger?: Logger;

    /** Timeout settings */
    timeouts?: TimeoutConfig;
}

export interface TimeoutConfig {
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

export interface Logger {
    debug: (message: string, ...args: unknown[]) => void;
    info: (message: string, ...args: unknown[]) => void;
    warn: (message: string, ...args: unknown[]) => void;
    error: (message: string, ...args: unknown[]) => void;
}

export const DEFAULT_TIMEOUTS: TimeoutConfig = {
    connection: 10000,
    authentication: 30000,
    payment: 60000,
    request: 10000,
    heartbeat: 30000,
};

// ============================================================================
// Utility Types
// ============================================================================

export type DeepPartial<T> = {
    [P in keyof T]?: T[P] extends object ? DeepPartial<T[P]> : T[P];
};

export type EventHandler<T extends keyof PayStreamEvents> = PayStreamEvents[T];

export interface Disposable {
    dispose(): void;
}
