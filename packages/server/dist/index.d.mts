import { WebSocket } from 'ws';
import { EventEmitter } from 'eventemitter3';
import { PaymentGate, Hex, ConnectionState, PricingModel, Address, NetworkId, Logger } from '@paystream/core';
export { ConnectionState, PaymentDetails, PaymentPayload, PricingModel, PricingModelType, ServerMetrics } from '@paystream/core';

/**
 * PayStream Server
 * Server-side SDK for building payment-gated WebSocket services
 */

interface PayStreamServerConfig {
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
interface PayStreamConnection {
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
interface PayStreamServerEvents {
    'listening': (port: number) => void;
    'connection': (client: PayStreamConnection) => void;
    'disconnection': (client: PayStreamConnection, code: number, reason: string) => void;
    'message': (client: PayStreamConnection, data: unknown) => void;
    'payment:received': (client: PayStreamConnection, amount: string) => void;
    'session:start': (client: PayStreamConnection, sessionId: Hex) => void;
    'error': (error: Error) => void;
}
declare class PayStreamServer extends EventEmitter<PayStreamServerEvents> {
    private config;
    private logger;
    private wss;
    private connections;
    private sessions;
    private channel;
    private x402;
    private metrics;
    private startTime;
    constructor(config: PayStreamServerConfig);
    start(): Promise<void>;
    stop(): void;
    private handleConnection;
    private setupConnectionEvents;
    private handleMessage;
    private handlePaymentMessage;
    private handleControlMessage;
    private handleClose;
    private sendData;
    private sendControl;
    private sendPayment;
    private sendRaw;
    private recordRevenue;
    private generateId;
    private generateSessionId;
}

export { type PayStreamConnection, PayStreamServer, type PayStreamServerConfig, type PayStreamServerEvents };
