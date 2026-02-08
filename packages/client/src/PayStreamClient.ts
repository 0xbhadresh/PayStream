/**
 * PayStream Client
 * High-level client SDK for consuming PayStream-enabled services
 */

import { EventEmitter } from 'eventemitter3';
import {
    PayStreamSocket,
    NitroliteChannel,
    X402Handler,
    type PayStreamMessage,
    type PaymentDetails,
    type PaymentPayload,
    type PricingModel,
    type ConnectionState,
    type ClientMetrics,
    type PayStreamError,
    type BalanceUpdateData,
    type SessionEndData,
    type Address,
    type Hex,
    type Currency,
    type NetworkId,
    type Logger,
    type TimeoutConfig,
    DEFAULT_TIMEOUTS,
} from '@paystream/core';

// ============================================================================
// Types
// ============================================================================

export interface WalletAdapter {
    /** Wallet address */
    address: Address;

    /** Sign a message */
    signMessage: (message: string) => Promise<Hex>;

    /** Sign EIP-712 typed data */
    signTypedData: (domain: any, types: any, message: any) => Promise<Hex>;

    /** Get chain ID */
    getChainId: () => Promise<number>;
}

export interface PayStreamClientConfig {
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

export interface PayStreamClientEvents {
    // Connection
    'connect': () => void;
    'disconnect': (reason: string) => void;
    'reconnecting': (attempt: number) => void;
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;

    // Session
    'session:start': (sessionId: Hex, pricing: PricingModel) => void;
    'session:end': (data: SessionEndData) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;

    // Payment
    'payment:required': (details: PaymentDetails) => void;
    'payment:pending': (amount: string) => void;
    'payment:success': (amount: string) => void;
    'payment:failed': (error: PayStreamError) => void;

    // Balance
    'balance:update': (data: BalanceUpdateData) => void;
    'balance:low': (balance: string, threshold: string) => void;

    // Messages
    'message': (data: unknown) => void;

    // Errors
    'error': (error: PayStreamError) => void;
}

// ============================================================================
// PayStream Client
// ============================================================================

export class PayStreamClient extends EventEmitter<PayStreamClientEvents> {
    private config: PayStreamClientConfig;
    private logger: Logger;
    private timeouts: TimeoutConfig;

    // Components
    private socket: PayStreamSocket | null = null;
    private channel: NitroliteChannel | null = null;
    private x402: X402Handler | null = null;

    // State
    private sessionId: Hex | null = null;
    private pricing: PricingModel | null = null;
    private currentBalance = '0';
    private totalSpent = '0';
    private approvedSpend = '0';

    // Metrics
    private metrics: ClientMetrics = {
        messagesReceived: 0,
        messagesSent: 0,
        bytesReceived: 0,
        bytesSent: 0,
        totalSpent: '0',
        currentBalance: '0',
        sessionDuration: 0,
        averageLatency: 0,
        paymentsMade: 0,
    };

    private sessionStartTime = 0;
    private latencies: number[] = [];

    constructor(config: PayStreamClientConfig) {
        super();
        this.config = {
            currency: 'USDC',
            autoApprove: false,
            autoReconnect: true,
            maxReconnectAttempts: 5,
            networkId: 'base',
            ...config,
        };

        this.logger = config.logger || console;
        this.timeouts = { ...DEFAULT_TIMEOUTS, ...config.timeouts };
        this.approvedSpend = config.maxSpend;

        // Initialize x402 handler if facilitator URL provided
        if (config.facilitatorUrl) {
            this.x402 = new X402Handler({
                facilitatorUrl: config.facilitatorUrl,
                recipient: '0x0000000000000000000000000000000000000000' as Address, // Will be set by server
                networks: [config.networkId || 'base'],
                currencies: [config.currency || 'USDC'],
                logger: this.logger,
            });
        }
    }

    // ==========================================================================
    // Connection
    // ==========================================================================

    async connect(): Promise<void> {
        this.logger.info(`Connecting to PayStream: ${this.config.serverUrl}`);

        // Create socket
        this.socket = new PayStreamSocket({
            url: this.config.serverUrl,
            autoReconnect: this.config.autoReconnect!,
            maxReconnectAttempts: this.config.maxReconnectAttempts!,
            reconnectInterval: 3000,
            heartbeatInterval: this.timeouts.heartbeat,
            connectionTimeout: this.timeouts.connection,
            logger: this.logger,
        });

        // Set up event handlers
        this.setupSocketEvents();

        // Connect
        await this.socket.connect();

        // Initialize Nitrolite channel if configured
        if (this.config.clearNodeUrl) {
            await this.initializeChannel();
        }
    }

    async disconnect(): Promise<void> {
        this.logger.info('Disconnecting from PayStream');

        // Close session if active
        if (this.sessionId && this.channel) {
            try {
                await this.channel.closeAppSession(this.sessionId);
            } catch (error) {
                this.logger.error('Failed to close session:', error);
            }
        }

        // Disconnect socket
        if (this.socket) {
            this.socket.disconnect();
            this.socket = null;
        }

        // Disconnect channel
        if (this.channel) {
            this.channel.disconnect();
            this.channel = null;
        }

        this.emit('disconnect', 'User initiated disconnect');
    }

    private async initializeChannel(): Promise<void> {
        if (!this.config.clearNodeUrl) return;

        this.channel = new NitroliteChannel(
            {
                clearNodeUrl: this.config.clearNodeUrl,
                channelId: this.config.channelId,
                networks: [this.config.networkId!],
                autoCreate: true,
            },
            {
                address: this.config.wallet.address,
                signMessage: this.config.wallet.signMessage,
                signTypedData: this.config.wallet.signTypedData,
            },
            this.logger
        );

        // Set up channel events
        this.channel.on('authenticated', (jwt) => {
            this.logger.info('Nitrolite channel authenticated');
        });

        this.channel.on('session:created', (session) => {
            this.sessionId = session.id;
            this.emit('session:start', session.id, this.pricing!);
        });

        this.channel.on('error', (error) => {
            this.emit('error', {
                code: 'CHANNEL_ERROR',
                message: error.message,
                timestamp: Date.now(),
                recoverable: true,
            });
        });

        // Connect to ClearNode
        await this.channel.connect();
    }

    // ==========================================================================
    // Messaging
    // ==========================================================================

    /**
     * Send data to the server
     */
    send(data: unknown): void {
        if (!this.socket || !this.socket.isConnected()) {
            throw new Error('Not connected');
        }

        const dataStr = typeof data === 'string' ? data : JSON.stringify(data);
        this.metrics.messagesSent++;
        this.metrics.bytesSent += dataStr.length;

        this.socket.sendData(data);
    }

    /**
     * Subscribe to a topic/channel
     */
    subscribe(topic: string, handler: (data: unknown) => void): () => void {
        const listener = (msg: PayStreamMessage) => {
            const payload = msg.payload as any;
            if (payload.topic === topic) {
                handler(payload.data);
            }
        };

        this.socket?.on('message', listener as any);

        // Send subscription request
        this.socket?.sendControl('SUBSCRIBE', { topic });

        // Return unsubscribe function
        return () => {
            this.socket?.off('message', listener as any);
            this.socket?.sendControl('UNSUBSCRIBE', { topic });
        };
    }

    // ==========================================================================
    // Payment Handling
    // ==========================================================================

    private async handlePaymentRequired(details: PaymentDetails): Promise<void> {
        this.logger.info('Payment required:', details.amount, details.currency);
        this.emit('payment:required', details);

        // Check if we can auto-approve
        const canAutoApprove = this.canAutoApprove(details.amount);

        if (canAutoApprove) {
            await this.makePayment(details);
        }
    }

    private canAutoApprove(amount: string): boolean {
        if (!this.config.autoApprove) return false;

        const requested = BigInt(amount);
        const approved = BigInt(this.approvedSpend);
        const spent = BigInt(this.totalSpent);

        return spent + requested <= approved;
    }

    /**
     * Make a payment (called automatically or manually)
     */
    async makePayment(details: PaymentDetails): Promise<void> {
        this.emit('payment:pending', details.amount);

        try {
            // Determine payment scheme
            const scheme = this.selectPaymentScheme(details.accepts);

            let payload: PaymentPayload;

            if (scheme.scheme === 'nitrolite' && this.channel && this.sessionId) {
                // Use Nitrolite channel
                await this.channel.sendPayment(
                    this.sessionId,
                    details.recipient,
                    details.amount
                );

                payload = {
                    scheme,
                    signature: '0x' as Hex, // Handled by channel
                    payload: { sessionId: this.sessionId },
                    timestamp: Date.now(),
                };
            } else if (scheme.scheme.startsWith('x402') && this.x402) {
                // Use x402
                const x402Options = this.x402.paymentDetailsToX402(details);
                const signature = await this.x402.createPaymentSignature(
                    this.config.wallet,
                    x402Options[0],
                    details.amount
                );

                payload = this.x402.x402ToPaymentPayload(signature);
            } else {
                throw new Error('No supported payment scheme');
            }

            // Send payment to server
            this.socket?.sendPayment('PAYMENT_SIGNATURE', {
                requestId: details.requestId,
                payload,
            });

            // Update spent amount
            this.totalSpent = (BigInt(this.totalSpent) + BigInt(details.amount)).toString();
            this.metrics.totalSpent = this.totalSpent;
            this.metrics.paymentsMade++;

            this.emit('payment:success', details.amount);

        } catch (error) {
            this.logger.error('Payment failed:', error);
            this.emit('payment:failed', {
                code: 'PAYMENT_FAILED',
                message: (error as Error).message,
                timestamp: Date.now(),
                recoverable: true,
            });
        }
    }

    private selectPaymentScheme(schemes: PaymentDetails['accepts']): PaymentDetails['accepts'][0] {
        // Prefer Nitrolite if channel is available
        if (this.channel?.authenticated) {
            const nitro = schemes.find((s) => s.scheme === 'nitrolite');
            if (nitro) return nitro;
        }

        // Fall back to x402
        const x402 = schemes.find((s) => s.scheme.startsWith('x402'));
        if (x402) return x402;

        // Return first available
        if (schemes.length > 0) {
            return schemes[0];
        }

        throw new Error('No payment scheme available');
    }

    // ==========================================================================
    // Event Handling
    // ==========================================================================

    private setupSocketEvents(): void {
        if (!this.socket) return;

        // Connection events
        this.socket.on('open', () => {
            this.sessionStartTime = Date.now();
            this.emit('connect');
        });

        this.socket.on('close', (code, reason) => {
            this.calculateFinalMetrics();
            this.emit('disconnect', reason);
        });

        this.socket.on('reconnecting', (attempt) => {
            this.emit('reconnecting', attempt);
        });

        this.socket.on('state:change', (state, prevState) => {
            this.emit('state:change', state, prevState);
        });

        // Session events
        this.socket.on('session:start', (sessionId, pricing) => {
            this.sessionId = sessionId;
            this.pricing = pricing;
            this.sessionStartTime = Date.now();
            this.emit('session:start', sessionId, pricing);
        });

        this.socket.on('session:pause', (reason) => {
            this.emit('session:pause', reason);
        });

        this.socket.on('session:resume', () => {
            this.emit('session:resume');
        });

        this.socket.on('session:end', (reason) => {
            this.calculateFinalMetrics();
            this.emit('session:end', {
                reason: reason as any,
                finalBalance: this.currentBalance,
                totalSpent: this.totalSpent,
                messageCount: this.metrics.messagesReceived,
                duration: Math.floor((Date.now() - this.sessionStartTime) / 1000),
            });
        });

        // Payment events
        this.socket.on('payment:required', (details) => {
            this.handlePaymentRequired(details);
        });

        // Data events
        this.socket.on('data', (data) => {
            this.metrics.messagesReceived++;
            if (typeof data === 'string') {
                this.metrics.bytesReceived += data.length;
            }
            this.emit('message', data);
        });

        // Error events
        this.socket.on('error', (error) => {
            this.emit('error', error);
        });
    }

    // ==========================================================================
    // Metrics
    // ==========================================================================

    getMetrics(): ClientMetrics {
        // Update dynamic metrics
        this.metrics.currentBalance = this.currentBalance;
        this.metrics.sessionDuration = Math.floor((Date.now() - this.sessionStartTime) / 1000);

        if (this.latencies.length > 0) {
            this.metrics.averageLatency =
                this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length;
        }

        return { ...this.metrics };
    }

    private calculateFinalMetrics(): void {
        this.metrics.sessionDuration = Math.floor((Date.now() - this.sessionStartTime) / 1000);
        this.metrics.currentBalance = this.currentBalance;
        this.metrics.totalSpent = this.totalSpent;
    }

    recordLatency(ms: number): void {
        this.latencies.push(ms);
        // Keep last 100 latency samples
        if (this.latencies.length > 100) {
            this.latencies.shift();
        }
    }

    // ==========================================================================
    // State Getters
    // ==========================================================================

    get connected(): boolean {
        return this.socket?.isConnected() ?? false;
    }

    get paused(): boolean {
        return this.socket?.isPaused() ?? false;
    }

    get awaitingPayment(): boolean {
        return this.socket?.isAwaitingPayment() ?? false;
    }

    get balance(): string {
        return this.currentBalance;
    }

    get spent(): string {
        return this.totalSpent;
    }

    get session(): Hex | null {
        return this.sessionId;
    }

    get state(): ConnectionState {
        return this.socket?.getState() ?? 'disconnected';
    }

    // ==========================================================================
    // Cleanup
    // ==========================================================================

    dispose(): void {
        this.disconnect();
        this.removeAllListeners();
    }
}
