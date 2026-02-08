/**
 * PayStream Server
 * Server-side SDK for building payment-gated WebSocket services
 */

import { WebSocketServer, WebSocket } from 'ws';
import { EventEmitter } from 'eventemitter3';
import { IncomingMessage } from 'http';
import {
    PaymentGate,
    X402Handler,
    NitroliteChannel,
    type PayStreamMessage,
    type PricingModel,
    type AppSession,
    type PaymentDetails,
    type PaymentPayload,
    type ConnectionState,
    type ServerMetrics,
    type PayStreamError,
    type Address,
    type Hex,
    type Logger,
    type NetworkId,
} from '@paystream/core';

// ============================================================================
// Types
// ============================================================================

export interface PayStreamServerConfig {
    /** Port to listen on */
    port?: number;

    /** Existing HTTP server to attach to */
    server?: any;

    /** Pricing configuration */
    pricing: PricingModel;

    /** Payment recipient address */
    recipient: Address;

    /** Supported networks */
    networks: NetworkId[];

    /** ClearNode URL (for Nitrolite) */
    clearNodeUrl?: string;

    /** x402 Facilitator URL */
    facilitatorUrl?: string;

    /** Session timeout (seconds) */
    sessionTimeout?: number;

    /** Grace period for payments (seconds) */
    gracePeriod?: number;

    /** Max concurrent connections */
    maxConnections?: number;

    /** Logger */
    logger?: Logger;
}

export interface PayStreamConnection {
    /** Connection ID */
    id: string;

    /** WebSocket instance */
    ws: WebSocket;

    /** Remote address */
    remoteAddress: string;

    /** Payment gate instance */
    paymentGate: PaymentGate;

    /** Session ID (if established) */
    sessionId?: Hex;

    /** Connection state */
    state: ConnectionState;

    /** Send data to client */
    send: (data: unknown) => void;

    /** Close connection */
    close: (code?: number, reason?: string) => void;
}

export interface PayStreamServerEvents {
    'listening': (port: number) => void;
    'connection': (client: PayStreamConnection) => void;
    'disconnection': (client: PayStreamConnection, code: number, reason: string) => void;
    'message': (client: PayStreamConnection, data: unknown) => void;
    'payment:received': (client: PayStreamConnection, amount: string) => void;
    'session:start': (client: PayStreamConnection, sessionId: Hex) => void;
    'error': (error: Error) => void;
}

// ============================================================================
// PayStream Server Implementation
// ============================================================================

export class PayStreamServer extends EventEmitter<PayStreamServerEvents> {
    private config: PayStreamServerConfig;
    private logger: Logger;
    private wss: WebSocketServer | null = null;

    // State
    private connections: Map<string, PayStreamConnection> = new Map();
    private sessions: Map<Hex, PayStreamConnection> = new Map();

    // Components
    private channel: NitroliteChannel | null = null;
    private x402: X402Handler | null = null;

    // Metrics
    private metrics: ServerMetrics = {
        activeSessions: 0,
        totalSessions: 0,
        totalRevenue: '0',
        revenueByCurrency: { USDC: '0', USDT: '0', DAI: '0', ETH: '0', WETH: '0' },
        averageSessionDuration: 0,
        messagesPerSecond: 0,
        paymentsProcessed: 0,
        failedPayments: 0,
    };

    private startTime = 0;

    constructor(config: PayStreamServerConfig) {
        super();
        this.config = {
            sessionTimeout: 3600,
            gracePeriod: 60,
            maxConnections: 1000,
            ...config,
        };
        this.logger = config.logger || console;

        // Initialize handlers
        if (config.facilitatorUrl) {
            this.x402 = new X402Handler({
                facilitatorUrl: config.facilitatorUrl,
                recipient: config.recipient,
                networks: config.networks,
                currencies: [config.pricing.currency],
                logger: this.logger,
            });
        }
    }

    // ==========================================================================
    // Lifecycle
    // ==========================================================================

    async start(): Promise<void> {
        this.logger.info('Starting PayStream Server...');
        this.startTime = Date.now();

        // Initialize Nitrolite channel if configured
        if (this.config.clearNodeUrl) {
            // Note: Server needs a signer/wallet to interact with ClearNode
            // For this implementation we'll assume it's passed or handled externally
            // In a real implementation, you'd pass a backend wallet here
        }

        // Start WebSocket Server
        this.wss = new WebSocketServer({
            port: this.config.port,
            server: this.config.server,
            clientTracking: true,
        });

        this.wss.on('listening', () => {
            this.logger.info(`PayStream Server listening on port ${this.config.port}`);
            this.emit('listening', this.config.port || 0);
        });

        this.wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
            this.handleConnection(ws, req);
        });

        this.wss.on('error', (error) => {
            this.logger.error('WebSocket Server error:', error);
            this.emit('error', error);
        });
    }

    stop(): void {
        this.logger.info('Stopping PayStream Server...');

        // Close all connections
        for (const conn of this.connections.values()) {
            conn.close(1001, 'Server shutting down');
        }

        this.wss?.close();
        this.wss = null;
    }

    // ==========================================================================
    // Connection Handling
    // ==========================================================================

    private handleConnection(ws: WebSocket, req: IncomingMessage): void {
        if (this.connections.size >= (this.config.maxConnections || 1000)) {
            ws.close(1008, 'Max connections reached');
            return;
        }

        const connectionId = this.generateId();
        const remoteAddress = req.socket.remoteAddress || 'unknown';

        this.logger.info(`New connection: ${connectionId} from ${remoteAddress}`);

        // Initialize PaymentGate for this connection
        const paymentGate = new PaymentGate({
            pricing: this.config.pricing,
            recipient: this.config.recipient,
            networks: this.config.networks,
            lowBalanceThreshold: '0', // Server doesn't track low balance warnings
            gracePeriod: this.config.gracePeriod!,
            facilitatorUrl: this.config.facilitatorUrl,
            logger: this.logger,
        });

        const connection: PayStreamConnection = {
            id: connectionId,
            ws,
            remoteAddress,
            paymentGate,
            state: 'awaiting_payment',

            send: (data: unknown) => {
                if (!connection.sessionId && !connection.paymentGate.getBalance()) {
                    // If strict payment gating is required before sending ANY data, check here.
                    // For now, we allow sending but track billing.
                }

                // Track usage (billing)
                const size = typeof data === 'string' ? data.length : JSON.stringify(data).length;
                const result = paymentGate.recordMessage(size);

                if (result.needsPayment) {
                    // If balance depleted, pause stream and request payment
                    this.sendControl(ws, 'STREAM_PAUSE', { reason: 'payment_required' });
                    const details = paymentGate.requestPayment('balance_low');
                    this.sendPayment(ws, 'PAYMENT_REQUIRED', { details });
                    connection.state = 'paused';
                }

                // Send data
                this.sendData(ws, data);
            },

            close: (code = 1000, reason = 'Normal closure') => {
                ws.close(code, reason);
            },
        };

        // Store connection
        this.connections.set(connectionId, connection);
        this.metrics.totalSessions++;
        this.metrics.activeSessions++;

        // Setup event listeners
        this.setupConnectionEvents(connection, ws, paymentGate);

        // DEBUG LOG
        this.logger.info(`PayStreamServer Debug: Rate is '${this.config.pricing.rate}' (Type: ${typeof this.config.pricing.rate})`);

        // Initial handshake - Request initial payment or session start
        if (String(this.config.pricing.rate).trim() !== '0') {
            const details = paymentGate.requestPayment('initial_payment');
            this.sendPayment(ws, 'PAYMENT_REQUIRED', { details });
        }

        this.emit('connection', connection);
    }

    private setupConnectionEvents(
        conn: PayStreamConnection,
        ws: WebSocket,
        gate: PaymentGate
    ): void {
        // WebSocket events
        ws.on('message', (data: Buffer) => {
            this.handleMessage(conn, data);
        });

        ws.on('close', (code, reason) => {
            this.handleClose(conn, code, reason.toString());
        });

        ws.on('error', (error) => {
            this.logger.error(`Connection error ${conn.id}:`, error);
        });

        // PaymentGate events
        gate.on('payment:verified', (requestId, amount) => {
            this.logger.info(`Payment verified for ${conn.id}: ${amount}`);

            this.recordRevenue(amount, this.config.pricing.currency);
            this.metrics.paymentsProcessed++;

            // Notify client
            this.sendPayment(ws, 'PAYMENT_VERIFIED', { requestId, amount });
            this.emit('payment:received', conn, amount);

            // Resume if paused
            if (conn.state === 'paused' || conn.state === 'awaiting_payment') {
                conn.state = 'active';
                this.sendControl(ws, 'STREAM_RESUME', {});

                // If this was initial payment, start session
                if (!conn.sessionId) {
                    const sessionId = this.generateSessionId();
                    conn.sessionId = sessionId;
                    this.sessions.set(sessionId, conn);

                    this.sendControl(ws, 'SESSION_START', {
                        appSessionId: sessionId,
                        pricing: this.config.pricing,
                    });

                    this.emit('session:start', conn, sessionId);
                }
            }
        });

        gate.on('payment:failed', (requestId, reason) => {
            this.logger.warn(`Payment failed for ${conn.id}: ${reason}`);
            this.metrics.failedPayments++;
            this.sendPayment(ws, 'PAYMENT_FAILED', { requestId, reason });
        });

        gate.on('balance:depleted', () => {
            if (conn.state !== 'paused') {
                conn.state = 'paused';
                this.sendControl(ws, 'STREAM_PAUSE', { reason: 'balance_depleted' });
            }
        });

        // Start Gate
        gate.start('0');
    }

    // ==========================================================================
    // Message Handling
    // ==========================================================================

    private handleMessage(conn: PayStreamConnection, data: Buffer): void {
        try {
            const message = JSON.parse(data.toString()) as PayStreamMessage;

            switch (message.type) {
                case 'PAYMENT':
                    this.handlePaymentMessage(conn, message);
                    break;

                case 'CONTROL':
                    this.handleControlMessage(conn, message);
                    break;

                case 'DATA':
                    this.emit('message', conn, message.payload.data);
                    break;

                case 'PING':
                    this.sendRaw(conn.ws, {
                        type: 'PONG',
                        id: 'pong_' + Date.now(),
                        timestamp: Date.now(),
                        payload: { action: 'pong', data: {} }
                    });
                    break;
            }
        } catch (error) {
            this.logger.error('Failed to parse message:', error);
        }
    }

    private handlePaymentMessage(conn: PayStreamConnection, message: PayStreamMessage): void {
        const { action, data } = message.payload;

        if (action === 'PAYMENT_SIGNATURE') {
            const { payload } = data as { payload: PaymentPayload };

            // Process payment with Gate
            conn.paymentGate.processPayment(payload)
                .catch(err => {
                    this.logger.error('Error processing payment:', err);
                });
        }
    }

    private handleControlMessage(conn: PayStreamConnection, message: PayStreamMessage): void {
        // Handle client-initiated control messages if needed
    }

    private handleClose(conn: PayStreamConnection, code: number, reason: string): void {
        this.logger.info(`Connection closed ${conn.id}: ${code} ${reason}`);

        conn.paymentGate.stop();

        this.connections.delete(conn.id);
        if (conn.sessionId) {
            this.sessions.delete(conn.sessionId);
        }

        this.metrics.activeSessions--;

        // Update session duration metric
        const duration = conn.paymentGate.getSessionDuration();
        const totalSessions = this.metrics.totalSessions;
        const currentAvg = this.metrics.averageSessionDuration;
        // Iterative average update
        this.metrics.averageSessionDuration =
            (currentAvg * (totalSessions - 1) + duration) / totalSessions;

        this.emit('disconnection', conn, code, reason);
    }

    // ==========================================================================
    // Sending Helpers
    // ==========================================================================

    private sendData(ws: WebSocket, data: unknown): void {
        this.sendRaw(ws, {
            type: 'DATA',
            id: this.generateId(),
            timestamp: Date.now(),
            payload: { action: 'message', data },
        });
    }

    private sendControl(ws: WebSocket, action: string, data: unknown): void {
        this.sendRaw(ws, {
            type: 'CONTROL',
            id: this.generateId(),
            timestamp: Date.now(),
            payload: { action, data },
        });
    }

    private sendPayment(ws: WebSocket, action: string, data: unknown): void {
        this.sendRaw(ws, {
            type: 'PAYMENT',
            id: this.generateId(),
            timestamp: Date.now(),
            payload: { action, data },
        });
    }

    private sendRaw(ws: WebSocket, message: PayStreamMessage): void {
        if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(message));
        }
    }

    // ==========================================================================
    // Metrics & Utils
    // ==========================================================================

    private recordRevenue(amount: string, currency: string): void {
        // Add to total
        this.metrics.totalRevenue = (
            BigInt(this.metrics.totalRevenue) + BigInt(amount)
        ).toString();

        // Add to specific currency bucket
        const current = this.metrics.revenueByCurrency[currency as keyof typeof this.metrics.revenueByCurrency] || '0';
        this.metrics.revenueByCurrency[currency as keyof typeof this.metrics.revenueByCurrency] =
            (BigInt(current) + BigInt(amount)).toString();
    }

    private generateId(): string {
        return Math.random().toString(36).substring(2, 10);
    }

    private generateSessionId(): Hex {
        return `0x${Array(64).fill(0).map(() => Math.floor(Math.random() * 16).toString(16)).join('')}` as Hex;
    }
}
