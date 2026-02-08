/**
 * Nitrolite Channel Manager
 * Handles state channel lifecycle and communication with ClearNode
 */

import { EventEmitter } from 'eventemitter3';
import { NitroliteRPC } from '@erc7824/nitrolite';
import type {
    Address,
    Hex,
    ChannelConfig,
    ChannelState,
    ChannelStatus,
    ChannelAllocation,
    AppSessionConfig,
    AppSession,
    Logger,
    Currency,
} from '../types/index.js';

// ============================================================================
// Events
// ============================================================================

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

// ============================================================================
// Types
// ============================================================================

interface MessageSigner {
    signMessage: (message: string) => Promise<Hex>;
    signTypedData: (domain: any, types: any, message: any) => Promise<Hex>;
    address: Address;
}

interface AuthRequest {
    address: Address;
    session_key: Address;
    application: string;
    expires_at: string;
    scope: string;
    allowances: Allowance[];
}

interface Allowance {
    asset: Currency | Address;
    amount: string;
}

// ============================================================================
// Nitrolite Channel
// ============================================================================

export class NitroliteChannel extends EventEmitter<NitroliteChannelEvents> {
    private ws: WebSocket | null = null;
    private config: ChannelConfig;
    private signer: MessageSigner;
    private logger: Logger;

    private isConnected = false;
    private isAuthenticated = false;
    private jwtToken: string | null = null;
    private channelState: ChannelState | null = null;
    private sessions: Map<string, AppSession> = new Map();

    private reconnectAttempts = 0;
    private maxReconnectAttempts = 5;
    private reconnectInterval = 3000;
    private pendingRequests: Map<number, { resolve: Function; reject: Function; timeout: NodeJS.Timeout }> = new Map();
    private requestCounter = 0;

    constructor(
        config: ChannelConfig,
        signer: MessageSigner,
        logger?: Logger
    ) {
        super();
        this.config = config;
        this.signer = signer;
        this.logger = logger || console;
    }

    // ==========================================================================
    // Connection Management
    // ==========================================================================

    async connect(): Promise<void> {
        return new Promise((resolve, reject) => {
            try {
                this.logger.info(`Connecting to ClearNode: ${this.config.clearNodeUrl}`);

                this.ws = new WebSocket(this.config.clearNodeUrl);

                const connectionTimeout = setTimeout(() => {
                    reject(new Error('Connection timeout'));
                    this.ws?.close();
                }, 10000);

                this.ws.onopen = () => {
                    clearTimeout(connectionTimeout);
                    this.isConnected = true;
                    this.reconnectAttempts = 0;
                    this.logger.info('WebSocket connection established');
                    this.emit('connected');

                    // Start authentication flow
                    this.sendAuthRequest()
                        .then(() => resolve())
                        .catch(reject);
                };

                this.ws.onmessage = (event) => {
                    this.handleMessage(event.data);
                };

                this.ws.onerror = (error) => {
                    this.logger.error('WebSocket error:', error);
                    this.emit('error', new Error('WebSocket error'));
                };

                this.ws.onclose = (event) => {
                    this.isConnected = false;
                    this.isAuthenticated = false;
                    this.logger.info(`WebSocket closed: ${event.code} ${event.reason}`);
                    this.emit('disconnected', event.reason || 'Connection closed');

                    if (event.code !== 1000) {
                        this.attemptReconnect();
                    }
                };
            } catch (error) {
                reject(error);
            }
        });
    }

    disconnect(): void {
        if (this.ws) {
            this.ws.close(1000, 'User initiated disconnect');
            this.ws = null;
        }
        this.isConnected = false;
        this.isAuthenticated = false;
    }

    private attemptReconnect(): void {
        if (this.reconnectAttempts >= this.maxReconnectAttempts) {
            this.logger.error('Maximum reconnection attempts reached');
            this.emit('error', new Error('Max reconnection attempts exceeded'));
            return;
        }

        this.reconnectAttempts++;
        const delay = this.reconnectInterval * Math.pow(2, this.reconnectAttempts - 1);

        this.logger.info(`Reconnecting in ${delay}ms (${this.reconnectAttempts}/${this.maxReconnectAttempts})`);

        setTimeout(() => {
            this.connect().catch((err) => {
                this.logger.error('Reconnection failed:', err);
            });
        }, delay);
    }

    // ==========================================================================
    // Authentication
    // ==========================================================================

    private async sendAuthRequest(): Promise<void> {
        const expiresAt = Math.floor(Date.now() / 1000) + 3600; // 1 hour

        const authRequest: AuthRequest = {
            address: this.signer.address,
            session_key: this.signer.address,
            application: 'paystream',
            expires_at: expiresAt.toString(),
            scope: 'console',
            allowances: [],
        };

        const message = this.createAuthRequestMessage(authRequest);
        this.send(message);
    }

    private createAuthRequestMessage(request: AuthRequest): string {
        const rpcRequest = NitroliteRPC.createRequest(
            this.nextRequestId(),
            'auth_request',
            [request],
            Date.now()
        );
        return JSON.stringify(rpcRequest);
    }

    private async handleAuthChallenge(challenge: string): Promise<void> {
        this.logger.info('Handling auth challenge');
        this.emit('auth:challenge', challenge);

        try {
            // Create EIP-712 typed data for signing
            const domain = {
                name: 'PayStream',
                version: '1',
            };

            const types = {
                Challenge: [
                    { name: 'challenge', type: 'string' },
                    { name: 'timestamp', type: 'uint256' },
                ],
            };

            const message = {
                challenge,
                timestamp: BigInt(Date.now()),
            };

            const signature = await this.signer.signTypedData(domain, types, message);

            const verifyMessage = NitroliteRPC.createRequest(
                this.nextRequestId(),
                'auth_verify',
                [{ challenge, signature }],
                Date.now()
            );

            this.send(JSON.stringify(verifyMessage));
        } catch (error) {
            this.logger.error('Failed to sign challenge:', error);
            this.emit('error', error as Error);
        }
    }

    // ==========================================================================
    // Message Handling
    // ==========================================================================

    private handleMessage(data: string): void {
        try {
            const message = JSON.parse(data);

            // Handle response
            if (message.res) {
                const [requestId, method, params, timestamp] = message.res;
                this.handleResponse(requestId, method, params);
                this.emit('message', method, params);
            }

            // Handle request (push from server)
            if (message.req) {
                const [requestId, method, params, timestamp] = message.req;
                this.handleRequest(method, params);
                this.emit('message', method, params);
            }
        } catch (error) {
            this.logger.error('Failed to parse message:', error);
        }
    }

    private handleResponse(requestId: number, method: string, params: any[]): void {
        const pending = this.pendingRequests.get(requestId);
        if (pending) {
            clearTimeout(pending.timeout);
            this.pendingRequests.delete(requestId);
            pending.resolve(params);
        }

        switch (method) {
            case 'auth_challenge':
                this.handleAuthChallenge(params[0]?.challenge);
                break;

            case 'auth_verify':
                if (params[0]?.success) {
                    this.isAuthenticated = true;
                    this.jwtToken = params[0]?.jwtToken;
                    this.logger.info('Authentication successful');
                    this.emit('authenticated', this.jwtToken!);
                } else {
                    this.emit('error', new Error('Authentication failed'));
                }
                break;

            case 'create_app_session':
                this.handleSessionCreated(params[0]);
                break;

            case 'close_app_session':
                this.handleSessionClosed(params[0]?.app_session_id);
                break;

            case 'get_channel':
                this.handleChannelUpdate(params[0]);
                break;
        }
    }

    private handleRequest(method: string, params: any[]): void {
        switch (method) {
            case 'payment_request':
                // Handle incoming payment request from server
                break;
            case 'state_update':
                // Handle state update push
                break;
        }
    }

    // ==========================================================================
    // Application Sessions
    // ==========================================================================

    async createAppSession(
        counterparty: Address,
        amount: string,
        asset: Currency = 'USDC'
    ): Promise<AppSession> {
        if (!this.isAuthenticated) {
            throw new Error('Not authenticated');
        }

        const definition: AppSessionConfig = {
            protocol: 'nitroliterpc',
            participants: [this.signer.address, counterparty],
            weights: [100, 0],
            quorum: 100,
            challenge: 0,
            nonce: Date.now(),
        };

        const allocations: ChannelAllocation[] = [
            {
                participant: this.signer.address,
                asset,
                amount,
            },
            {
                participant: counterparty,
                asset,
                amount: '0',
            },
        ];

        const requestId = this.nextRequestId();
        const message = NitroliteRPC.createRequest(
            requestId,
            'create_app_session',
            [{ definition, allocations }],
            Date.now()
        );

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error('Session creation timeout'));
            }, 30000);

            this.pendingRequests.set(requestId, {
                resolve: (params: any[]) => {
                    const session = this.createSessionFromResponse(params[0], definition, allocations);
                    resolve(session);
                },
                reject,
                timeout,
            });

            this.send(JSON.stringify(message));
        });
    }

    async closeAppSession(sessionId: Hex): Promise<void> {
        if (!this.isAuthenticated) {
            throw new Error('Not authenticated');
        }

        const session = this.sessions.get(sessionId);
        if (!session) {
            throw new Error('Session not found');
        }

        const requestId = this.nextRequestId();
        const message = NitroliteRPC.createRequest(
            requestId,
            'close_app_session',
            [{ app_session_id: sessionId, allocations: session.allocations }],
            Date.now()
        );

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error('Session close timeout'));
            }, 30000);

            this.pendingRequests.set(requestId, {
                resolve: () => resolve(),
                reject,
                timeout,
            });

            this.send(JSON.stringify(message));
        });
    }

    getSession(sessionId: Hex): AppSession | undefined {
        return this.sessions.get(sessionId);
    }

    getAllSessions(): AppSession[] {
        return Array.from(this.sessions.values());
    }

    // ==========================================================================
    // Channel Operations
    // ==========================================================================

    async getChannelInfo(): Promise<ChannelState | null> {
        if (!this.isAuthenticated) {
            throw new Error('Not authenticated');
        }

        const requestId = this.nextRequestId();
        const message = NitroliteRPC.createRequest(
            requestId,
            'get_channel',
            [],
            Date.now()
        );

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error('Get channel timeout'));
            }, 10000);

            this.pendingRequests.set(requestId, {
                resolve: (params: any[]) => {
                    resolve(this.channelState);
                },
                reject,
                timeout,
            });

            this.send(JSON.stringify(message));
        });
    }

    // ==========================================================================
    // Payment Operations
    // ==========================================================================

    async sendPayment(
        sessionId: Hex,
        recipient: Address,
        amount: string,
        asset: Currency = 'USDC'
    ): Promise<void> {
        const session = this.sessions.get(sessionId);
        if (!session) {
            throw new Error('Session not found');
        }

        // Update allocations
        const newAllocations = session.allocations.map((alloc) => {
            if (alloc.participant === this.signer.address) {
                return {
                    ...alloc,
                    amount: (BigInt(alloc.amount) - BigInt(amount)).toString(),
                };
            }
            if (alloc.participant === recipient) {
                return {
                    ...alloc,
                    amount: (BigInt(alloc.amount) + BigInt(amount)).toString(),
                };
            }
            return alloc;
        });

        const requestId = this.nextRequestId();
        const message = NitroliteRPC.createRequest(
            requestId,
            'update_allocations',
            [{ app_session_id: sessionId, allocations: newAllocations }],
            Date.now()
        );

        return new Promise((resolve, reject) => {
            const timeout = setTimeout(() => {
                this.pendingRequests.delete(requestId);
                reject(new Error('Payment timeout'));
            }, 10000);

            this.pendingRequests.set(requestId, {
                resolve: () => {
                    session.allocations = newAllocations;
                    session.totalTransferred = (
                        BigInt(session.totalTransferred) + BigInt(amount)
                    ).toString();
                    resolve();
                },
                reject,
                timeout,
            });

            this.send(JSON.stringify(message));
        });
    }

    // ==========================================================================
    // Helpers
    // ==========================================================================

    private send(message: string): void {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            throw new Error('WebSocket not connected');
        }
        this.ws.send(message);
    }

    private nextRequestId(): number {
        return ++this.requestCounter;
    }

    private handleSessionCreated(data: any): void {
        const session: AppSession = {
            id: data.app_session_id,
            status: 'open',
            createdAt: Date.now(),
            config: data.definition || {},
            allocations: data.allocations || [],
            messageCount: 0,
            totalTransferred: '0',
        };

        this.sessions.set(session.id, session);
        this.emit('session:created', session);
    }

    private handleSessionClosed(sessionId: Hex): void {
        this.sessions.delete(sessionId);
        this.emit('session:closed', sessionId);
    }

    private handleChannelUpdate(data: any): void {
        if (data) {
            this.channelState = {
                channelId: data.channel_id,
                status: data.status as ChannelStatus,
                participants: data.participants || [],
                allocations: data.allocations || [],
                turnNumber: BigInt(data.turn_number || 0),
            };
            this.emit('channel:update', this.channelState);
        }
    }

    private createSessionFromResponse(
        response: any,
        definition: AppSessionConfig,
        allocations: ChannelAllocation[]
    ): AppSession {
        const session: AppSession = {
            id: response.app_session_id,
            status: response.status || 'open',
            createdAt: Date.now(),
            config: definition,
            allocations,
            messageCount: 0,
            totalTransferred: '0',
        };

        this.sessions.set(session.id, session);
        return session;
    }

    // ==========================================================================
    // Getters
    // ==========================================================================

    get connected(): boolean {
        return this.isConnected;
    }

    get authenticated(): boolean {
        return this.isAuthenticated;
    }

    get channel(): ChannelState | null {
        return this.channelState;
    }
}
