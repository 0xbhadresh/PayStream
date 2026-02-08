/**
 * PayStream Socket
 * Core WebSocket implementation with payment integration
 */

import { EventEmitter } from 'eventemitter3';
import type {
    PayStreamMessage,
    MessageType,
    ConnectionState,
    ConnectionInfo,
    PayStreamError,
    PayStreamErrorCode,
    PaymentDetails,
    PricingModel,
    Hex,
    Logger,
} from '../types/index.js';

// ============================================================================
// Events
// ============================================================================

interface PayStreamSocketEvents {
    // Connection
    'open': () => void;
    'close': (code: number, reason: string) => void;
    'error': (error: PayStreamError) => void;
    'reconnecting': (attempt: number) => void;

    // State
    'state:change': (state: ConnectionState, prevState: ConnectionState) => void;

    // Messages
    'message': (message: PayStreamMessage) => void;
    'data': (data: unknown) => void;
    'payment': (message: PayStreamMessage) => void;
    'control': (message: PayStreamMessage) => void;

    // Payment flow
    'payment:required': (details: PaymentDetails) => void;
    'session:start': (sessionId: Hex, pricing: PricingModel) => void;
    'session:pause': (reason: string) => void;
    'session:resume': () => void;
    'session:end': (reason: string) => void;
}

// ============================================================================
// Configuration
// ============================================================================

export interface PayStreamSocketConfig {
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

export const DEFAULT_SOCKET_CONFIG: Partial<PayStreamSocketConfig> = {
    autoReconnect: true,
    maxReconnectAttempts: 5,
    reconnectInterval: 3000,
    heartbeatInterval: 30000,
    connectionTimeout: 10000,
};

// ============================================================================
// PayStream Socket
// ============================================================================

export class PayStreamSocket extends EventEmitter<PayStreamSocketEvents> {
    private config: PayStreamSocketConfig;
    private logger: Logger;

    private ws: WebSocket | null = null;
    private state: ConnectionState = 'disconnected';
    private info: ConnectionInfo;

    private reconnectAttempts = 0;
    private reconnectTimer: NodeJS.Timeout | null = null;
    private heartbeatTimer: NodeJS.Timeout | null = null;
    private connectionTimer: NodeJS.Timeout | null = null;

    private messageQueue: PayStreamMessage[] = [];
    private messageCounter = 0;
    private sequenceNumber = 0;

    constructor(config: PayStreamSocketConfig) {
        super();
        this.config = { ...DEFAULT_SOCKET_CONFIG, ...config };
        this.logger = config.logger || console;

        this.info = {
            state: 'disconnected',
            url: config.url,
            reconnectAttempts: 0,
        };
    }

    // ==========================================================================
    // Connection Management
    // ==========================================================================

    async connect(): Promise<void> {
        if (this.state === 'connecting' || this.state === 'active') {
            this.logger.warn('Already connected or connecting');
            return;
        }

        this.setState('connecting');

        return new Promise((resolve, reject) => {
            try {
                this.ws = new WebSocket(
                    this.config.url,
                    this.config.protocols
                );

                // Set connection timeout
                this.connectionTimer = setTimeout(() => {
                    this.ws?.close();
                    reject(this.createError('CONNECTION_FAILED', 'Connection timeout'));
                }, this.config.connectionTimeout);

                this.ws.onopen = () => {
                    this.handleOpen();
                    resolve();
                };

                this.ws.onclose = (event) => {
                    this.handleClose(event.code, event.reason);
                };

                this.ws.onerror = (event) => {
                    this.handleError(event);
                    reject(this.createError('CONNECTION_FAILED', 'WebSocket error'));
                };

                this.ws.onmessage = (event) => {
                    this.handleMessage(event.data);
                };
            } catch (error) {
                this.setState('error');
                reject(error);
            }
        });
    }

    disconnect(code = 1000, reason = 'Client disconnect'): void {
        this.clearTimers();

        if (this.ws) {
            this.ws.close(code, reason);
            this.ws = null;
        }

        this.setState('disconnected');
    }

    // ==========================================================================
    // Message Handling
    // ==========================================================================

    send(type: MessageType, action: string, data: unknown): string {
        const message = this.createMessage(type, action, data);
        this.sendRaw(message);
        return message.id;
    }

    sendData(data: unknown): string {
        return this.send('DATA', 'message', data);
    }

    sendPayment(action: string, data: unknown): string {
        return this.send('PAYMENT', action, data);
    }

    sendControl(action: string, data: unknown): string {
        return this.send('CONTROL', action, data);
    }

    private sendRaw(message: PayStreamMessage): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            // Queue message if not connected
            this.messageQueue.push(message);
            this.logger.warn('Message queued - not connected');
            return;
        }

        try {
            this.ws.send(JSON.stringify(message));
            this.logger.debug('Sent:', message.type, message.payload.action);
        } catch (error) {
            this.logger.error('Send failed:', error);
            this.emit('error', this.createError('NETWORK_ERROR', 'Send failed'));
        }
    }

    private handleMessage(data: string | Buffer): void {
        try {
            const raw = typeof data === 'string' ? data : data.toString();
            const message = JSON.parse(raw) as PayStreamMessage;

            this.logger.debug('Received:', message.type, message.payload?.action);

            // Emit generic message event
            this.emit('message', message);

            // Route by type
            switch (message.type) {
                case 'DATA':
                    this.emit('data', message.payload.data);
                    break;

                case 'PAYMENT':
                    this.handlePaymentMessage(message);
                    break;

                case 'CONTROL':
                    this.handleControlMessage(message);
                    break;

                case 'PING':
                    this.sendPong();
                    break;

                case 'PONG':
                    // Heartbeat response - connection alive
                    break;

                case 'ERROR':
                    this.handleErrorMessage(message);
                    break;
            }
        } catch (error) {
            this.logger.error('Failed to parse message:', error);
        }
    }

    private handlePaymentMessage(message: PayStreamMessage): void {
        this.emit('payment', message);

        const action = message.payload.action;
        const data = message.payload.data as any;

        switch (action) {
            case 'PAYMENT_REQUIRED':
                this.setState('awaiting_payment');
                this.emit('payment:required', data.details || data);
                break;

            case 'PAYMENT_VERIFIED':
                this.setState('active');
                break;

            case 'PAYMENT_FAILED':
                this.emit('error', this.createError('PAYMENT_FAILED', data.reason));
                break;
        }
    }

    private handleControlMessage(message: PayStreamMessage): void {
        this.emit('control', message);

        const action = message.payload.action;
        const data = message.payload.data as any;

        switch (action) {
            case 'SESSION_START':
                this.info.sessionId = data.appSessionId;
                this.setState('active');
                this.emit('session:start', data.appSessionId, data.pricing);
                break;

            case 'SESSION_END':
                this.info.sessionId = undefined;
                this.emit('session:end', data.reason);
                break;

            case 'STREAM_PAUSE':
            case 'SESSION_PAUSE':
                this.setState('paused');
                this.emit('session:pause', data.reason);
                break;

            case 'STREAM_RESUME':
            case 'SESSION_RESUME':
                this.setState('active');
                this.emit('session:resume');
                break;

            case 'HEARTBEAT':
                this.sendPong();
                break;
        }
    }

    private handleErrorMessage(message: PayStreamMessage): void {
        const data = message.payload.data as PayStreamError;
        this.emit('error', data);
    }

    // ==========================================================================
    // Connection Lifecycle
    // ==========================================================================

    private handleOpen(): void {
        this.clearConnectionTimer();
        this.reconnectAttempts = 0;

        this.info.connectedAt = Date.now();
        this.info.reconnectAttempts = 0;

        this.startHeartbeat();
        this.flushMessageQueue();

        this.logger.info('WebSocket connected');
        this.emit('open');

        // Wait for payment required or session start
        this.setState('awaiting_payment');
    }

    private handleClose(code: number, reason: string): void {
        this.clearTimers();
        this.ws = null;

        const wasConnected = this.state === 'active' || this.state === 'paused';
        this.setState('disconnected');

        this.logger.info(`WebSocket closed: ${code} ${reason}`);
        this.emit('close', code, reason);

        // Attempt reconnection if enabled and not clean close
        if (this.config.autoReconnect && code !== 1000 && wasConnected) {
            this.scheduleReconnect();
        }
    }

    private handleError(event: Event): void {
        this.clearConnectionTimer();
        this.logger.error('WebSocket error');
        this.emit('error', this.createError('NETWORK_ERROR', 'WebSocket error'));
    }

    // ==========================================================================
    // Reconnection
    // ==========================================================================

    private scheduleReconnect(): void {
        if (this.reconnectAttempts >= this.config.maxReconnectAttempts) {
            this.logger.error('Max reconnection attempts reached');
            this.emit('error', this.createError('CONNECTION_FAILED', 'Max reconnection attempts exceeded'));
            return;
        }

        this.reconnectAttempts++;
        this.info.reconnectAttempts = this.reconnectAttempts;

        const delay = this.config.reconnectInterval * Math.pow(2, this.reconnectAttempts - 1);

        this.logger.info(`Reconnecting in ${delay}ms (${this.reconnectAttempts}/${this.config.maxReconnectAttempts})`);
        this.emit('reconnecting', this.reconnectAttempts);

        this.reconnectTimer = setTimeout(() => {
            this.connect().catch((err) => {
                this.logger.error('Reconnection failed:', err);
            });
        }, delay);
    }

    // ==========================================================================
    // Heartbeat
    // ==========================================================================

    private startHeartbeat(): void {
        this.heartbeatTimer = setInterval(() => {
            this.sendPing();
        }, this.config.heartbeatInterval);
    }

    private sendPing(): void {
        const message = this.createMessage('PING', 'ping', { timestamp: Date.now() });
        this.sendRaw(message);
    }

    private sendPong(): void {
        const message = this.createMessage('PONG', 'pong', { timestamp: Date.now() });
        this.sendRaw(message);
    }

    // ==========================================================================
    // State Management
    // ==========================================================================

    private setState(newState: ConnectionState): void {
        if (this.state === newState) return;

        const prevState = this.state;
        this.state = newState;
        this.info.state = newState;
        this.info.lastActivity = Date.now();

        this.logger.debug(`State: ${prevState} -> ${newState}`);
        this.emit('state:change', newState, prevState);
    }

    getState(): ConnectionState {
        return this.state;
    }

    getInfo(): ConnectionInfo {
        return { ...this.info };
    }

    isConnected(): boolean {
        return this.state === 'active';
    }

    isPaused(): boolean {
        return this.state === 'paused';
    }

    isAwaitingPayment(): boolean {
        return this.state === 'awaiting_payment';
    }

    // ==========================================================================
    // Helpers
    // ==========================================================================

    private createMessage(
        type: MessageType,
        action: string,
        data: unknown
    ): PayStreamMessage {
        return {
            type,
            id: this.nextMessageId(),
            timestamp: Date.now(),
            seq: ++this.sequenceNumber,
            payload: {
                action,
                data,
            },
        };
    }

    private nextMessageId(): string {
        return `msg_${Date.now()}_${++this.messageCounter}`;
    }

    private createError(
        code: PayStreamErrorCode,
        message: string,
        details?: Record<string, unknown>
    ): PayStreamError {
        return {
            code,
            message,
            details,
            timestamp: Date.now(),
            recoverable: ['CONNECTION_FAILED', 'NETWORK_ERROR', 'RATE_LIMITED'].includes(code),
        };
    }

    private flushMessageQueue(): void {
        while (this.messageQueue.length > 0) {
            const message = this.messageQueue.shift();
            if (message) {
                this.sendRaw(message);
            }
        }
    }

    private clearTimers(): void {
        this.clearConnectionTimer();

        if (this.reconnectTimer) {
            clearTimeout(this.reconnectTimer);
            this.reconnectTimer = null;
        }

        if (this.heartbeatTimer) {
            clearInterval(this.heartbeatTimer);
            this.heartbeatTimer = null;
        }
    }

    private clearConnectionTimer(): void {
        if (this.connectionTimer) {
            clearTimeout(this.connectionTimer);
            this.connectionTimer = null;
        }
    }

    // ==========================================================================
    // Cleanup
    // ==========================================================================

    dispose(): void {
        this.disconnect();
        this.removeAllListeners();
    }
}
