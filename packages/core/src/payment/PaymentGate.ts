/**
 * Payment Gate
 * Manages payment requirements and validation for WebSocket sessions
 */

import { EventEmitter } from 'eventemitter3';
import type {
    PricingModel,
    PaymentDetails,
    PaymentPayload,
    PaymentReceipt,
    PaymentReason,
    PaymentScheme,
    Currency,
    NetworkId,
    Address,
    Hex,
    Logger,
} from '../types/index.js';

// ============================================================================
// Events
// ============================================================================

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

// ============================================================================
// Configuration
// ============================================================================

export interface PaymentGateConfig {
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

// ============================================================================
// Payment Tracking
// ============================================================================

interface PaymentRequest {
    id: string;
    details: PaymentDetails;
    createdAt: number;
    status: 'pending' | 'verified' | 'settled' | 'failed' | 'expired';
    payload?: PaymentPayload;
    receipt?: PaymentReceipt;
}

// ============================================================================
// Payment Gate Class
// ============================================================================

export class PaymentGate extends EventEmitter<PaymentGateEvents> {
    private config: PaymentGateConfig;
    private logger: Logger;

    // State
    private currentBalance = '0';
    private totalSpent = '0';
    private totalReceived = '0';

    // Tracking
    private paymentRequests: Map<string, PaymentRequest> = new Map();
    private usageCounter = 0;
    private sessionStartTime = 0;

    // Billing
    private billingTimer: NodeJS.Timeout | null = null;
    private gracePeriodTimer: NodeJS.Timeout | null = null;

    constructor(config: PaymentGateConfig) {
        super();
        this.config = config;
        this.logger = config.logger || console;
        this.sessionStartTime = Date.now(); // Default to now to prevent immediate expiry before start()
    }

    // ==========================================================================
    // Lifecycle
    // ==========================================================================

    start(initialBalance: string): void {
        this.currentBalance = initialBalance;
        this.sessionStartTime = Date.now();
        this.usageCounter = 0;

        // Start billing if per-minute pricing
        if (this.config.pricing.model === 'per-minute') {
            this.startBillingCycle();
        }

        this.logger.info(`PaymentGate started with balance: ${initialBalance} (DEBUG: New Code Active)`);
    }

    stop(): void {
        if (this.billingTimer) {
            clearInterval(this.billingTimer);
            this.billingTimer = null;
        }
        if (this.gracePeriodTimer) {
            clearTimeout(this.gracePeriodTimer);
            this.gracePeriodTimer = null;
        }
        this.logger.info('PaymentGate stopped');
    }

    // ==========================================================================
    // Usage Tracking & Billing
    // ==========================================================================

    /**
     * Record usage and deduct from balance
     */
    recordUsage(units = 1): { charged: string; newBalance: string; needsPayment: boolean } {
        // Validation: Grace Period
        const gracePeriodMs = (this.config.gracePeriod || 0) * 1000;
        const isGracePeriod = Date.now() < (this.sessionStartTime + gracePeriodMs);

        // DEBUG LOG
        console.log(`PaymentGate Debug: config.gracePeriod=${this.config.gracePeriod}, startTime=${this.sessionStartTime}, isGrace=${isGracePeriod}`);

        if (isGracePeriod) {
            // Free usage during grace period
            this.usageCounter += units;
            return {
                charged: '0',
                newBalance: this.currentBalance,
                needsPayment: false
            };
        }

        const rate = BigInt(this.parseAmount(this.config.pricing.rate));
        const chargeAmount = rate * BigInt(units);

        const currentBal = BigInt(this.currentBalance);

        if (currentBal < chargeAmount) {
            // Insufficient balance
            this.emit('balance:depleted');
            return {
                charged: '0',
                newBalance: this.currentBalance,
                needsPayment: true,
            };
        }

        // Deduct from balance
        const newBalance = currentBal - chargeAmount;
        this.currentBalance = newBalance.toString();
        this.totalSpent = (BigInt(this.totalSpent) + chargeAmount).toString();
        this.usageCounter += units;

        // Emit balance update
        this.emit('balance:update', this.currentBalance, this.totalSpent);

        // Check low balance threshold
        const threshold = BigInt(this.parseAmount(this.config.lowBalanceThreshold));
        if (newBalance <= threshold && newBalance > 0n) {
            this.emit('balance:low', this.currentBalance, this.config.lowBalanceThreshold);
        }

        return {
            charged: chargeAmount.toString(),
            newBalance: this.currentBalance,
            needsPayment: newBalance <= 0n,
        };
    }

    /**
     * Record message and charge accordingly
     */
    recordMessage(byteSize: number): ReturnType<typeof this.recordUsage> {
        const model = this.config.pricing.model;

        switch (model) {
            case 'per-message':
                return this.recordUsage(1);

            case 'per-byte':
                return this.recordUsage(byteSize);

            case 'per-token':
                // Caller should calculate tokens separately
                return { charged: '0', newBalance: this.currentBalance, needsPayment: false };

            default:
                return { charged: '0', newBalance: this.currentBalance, needsPayment: false };
        }
    }

    /**
     * Record token usage (for AI models)
     */
    recordTokens(tokenCount: number): ReturnType<typeof this.recordUsage> {
        if (this.config.pricing.model !== 'per-token') {
            throw new Error('Token billing only available with per-token pricing model');
        }
        return this.recordUsage(tokenCount);
    }

    private startBillingCycle(): void {
        const intervalMs = (this.config.pricing.billingInterval || 60) * 1000;

        this.billingTimer = setInterval(() => {
            const result = this.recordUsage(1);

            if (result.needsPayment) {
                this.requestPayment('balance_low');
            }
        }, intervalMs);
    }

    // ==========================================================================
    // Payment Requests
    // ==========================================================================

    /**
     * Create a payment request
     */
    requestPayment(
        reason: PaymentReason = 'balance_low',
        amount?: string
    ): PaymentDetails {
        const requestId = this.generateRequestId();

        // Calculate required amount if not specified
        const requiredAmount = amount || this.calculateRequiredAmount();

        const details: PaymentDetails = {
            requestId,
            amount: requiredAmount,
            currency: this.config.pricing.currency,
            recipient: this.config.recipient,
            networkId: this.config.networks[0],
            deadline: Math.floor(Date.now() / 1000) + this.config.gracePeriod + 60,
            reason,
            accepts: this.getAcceptedSchemes(),
        };

        // Store request
        this.paymentRequests.set(requestId, {
            id: requestId,
            details,
            createdAt: Date.now(),
            status: 'pending',
        });

        // Start grace period timer
        this.startGracePeriod(requestId);

        // Emit event
        this.emit('payment:required', details);

        this.logger.info(`Payment requested: ${requestId} for ${requiredAmount}`);
        return details;
    }

    /**
     * Process received payment
     */
    async processPayment(payload: PaymentPayload): Promise<boolean> {
        const requestId = this.findMatchingRequest(payload);
        if (!requestId) {
            this.logger.warn('No matching payment request found');
            return false;
        }

        const request = this.paymentRequests.get(requestId);
        if (!request) {
            return false;
        }

        this.emit('payment:received', payload);

        try {
            // Verify payment
            const verified = await this.verifyPayment(request.details, payload);

            if (!verified) {
                request.status = 'failed';
                this.emit('payment:failed', requestId, 'Verification failed');
                return false;
            }

            request.status = 'verified';
            request.payload = payload;

            // Clear grace period
            this.clearGracePeriod();

            // Add to balance
            this.currentBalance = (
                BigInt(this.currentBalance) + BigInt(request.details.amount)
            ).toString();
            this.totalReceived = (
                BigInt(this.totalReceived) + BigInt(request.details.amount)
            ).toString();

            this.emit('payment:verified', requestId, request.details.amount);
            this.emit('balance:update', this.currentBalance, this.totalSpent);

            // Settle payment (async, don't wait)
            this.settlePayment(request).catch((err) => {
                this.logger.error('Settlement failed:', err);
            });

            return true;
        } catch (error) {
            request.status = 'failed';
            this.emit('payment:failed', requestId, (error as Error).message);
            return false;
        }
    }

    // ==========================================================================
    // Verification & Settlement
    // ==========================================================================

    private async verifyPayment(
        details: PaymentDetails,
        payload: PaymentPayload
    ): Promise<boolean> {
        // For Nitrolite scheme, verification is handled by the channel
        if (payload.scheme.scheme === 'nitrolite') {
            return this.verifyNitrolitePayment(payload);
        }

        // For x402 schemes, use facilitator
        if (payload.scheme.scheme.startsWith('x402')) {
            return this.verifyX402Payment(details, payload);
        }

        return false;
    }

    private async verifyNitrolitePayment(payload: PaymentPayload): Promise<boolean> {
        // TODO: Implement Nitrolite signature verification
        // This would verify the state channel message signature
        return true;
    }

    private async verifyX402Payment(
        details: PaymentDetails,
        payload: PaymentPayload
    ): Promise<boolean> {
        if (!this.config.facilitatorUrl) {
            throw new Error('Facilitator URL not configured');
        }

        try {
            const response = await fetch(`${this.config.facilitatorUrl}/verify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    paymentDetails: details,
                    paymentPayload: payload,
                }),
            });

            if (!response.ok) {
                return false;
            }

            const result = await response.json();
            return result.valid === true;
        } catch (error) {
            this.logger.error('Verification request failed:', error);
            return false;
        }
    }

    private async settlePayment(request: PaymentRequest): Promise<void> {
        if (!request.payload) {
            throw new Error('No payment payload');
        }

        // For x402 schemes, settle via facilitator
        if (request.payload.scheme.scheme.startsWith('x402') && this.config.facilitatorUrl) {
            const response = await fetch(`${this.config.facilitatorUrl}/settle`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    paymentDetails: request.details,
                    paymentPayload: request.payload,
                }),
            });

            if (!response.ok) {
                throw new Error('Settlement failed');
            }

            const result = await response.json();

            request.status = 'settled';
            request.receipt = {
                id: result.receiptId || request.id,
                amount: request.details.amount,
                currency: request.details.currency,
                txHash: result.transactionHash,
                timestamp: Date.now(),
                status: 'settled',
            };

            this.emit('payment:settled', request.receipt);
        } else {
            // For Nitrolite, settlement happens when session closes
            request.status = 'settled';
            request.receipt = {
                id: request.id,
                amount: request.details.amount,
                currency: request.details.currency,
                timestamp: Date.now(),
                status: 'settled',
            };

            this.emit('payment:settled', request.receipt);
        }
    }

    // ==========================================================================
    // Grace Period Management
    // ==========================================================================

    private startGracePeriod(requestId: string): void {
        if (this.gracePeriodTimer) {
            clearTimeout(this.gracePeriodTimer);
        }

        this.gracePeriodTimer = setTimeout(() => {
            const request = this.paymentRequests.get(requestId);
            if (request && request.status === 'pending') {
                request.status = 'expired';
                this.emit('payment:failed', requestId, 'Grace period expired');
            }
        }, this.config.gracePeriod * 1000);
    }

    private clearGracePeriod(): void {
        if (this.gracePeriodTimer) {
            clearTimeout(this.gracePeriodTimer);
            this.gracePeriodTimer = null;
        }
    }

    // ==========================================================================
    // Helpers
    // ==========================================================================

    private generateRequestId(): string {
        return `pay_${Date.now()}_${Math.random().toString(36).substring(2, 10)}`;
    }

    private calculateRequiredAmount(): string {
        // Calculate amount needed for next billing period
        const rate = BigInt(this.parseAmount(this.config.pricing.rate));
        const minUnits = BigInt(this.config.pricing.minUnits || 10);
        return (rate * minUnits).toString();
    }

    private getAcceptedSchemes(): PaymentScheme[] {
        const schemes: PaymentScheme[] = [];

        for (const network of this.config.networks) {
            // Always accept Nitrolite
            schemes.push({
                scheme: 'nitrolite',
                networkId: network,
            });

            // Accept x402 if facilitator is configured
            if (this.config.facilitatorUrl) {
                schemes.push({
                    scheme: 'x402-exact',
                    networkId: network,
                });
            }
        }

        return schemes;
    }

    private findMatchingRequest(payload: PaymentPayload): string | null {
        // Find pending request that matches the payment
        for (const [id, request] of this.paymentRequests) {
            if (request.status === 'pending') {
                // Match by amount and deadline
                if (
                    request.details.amount === payload.payload.amount &&
                    request.details.deadline > Date.now() / 1000
                ) {
                    return id;
                }
            }
        }
        return null;
    }

    private parseAmount(amount: string): string {
        // Convert decimal string to smallest unit (e.g., USDC has 6 decimals)
        if (amount.includes('.')) {
            const [whole, decimal] = amount.split('.');
            const decimals = 6; // USDC decimals
            const paddedDecimal = decimal.padEnd(decimals, '0').slice(0, decimals);
            return whole + paddedDecimal;
        }
        return amount;
    }

    // ==========================================================================
    // Getters
    // ==========================================================================

    getBalance(): string {
        return this.currentBalance;
    }

    getTotalSpent(): string {
        return this.totalSpent;
    }

    getTotalReceived(): string {
        return this.totalReceived;
    }

    getUsageCount(): number {
        return this.usageCounter;
    }

    getSessionDuration(): number {
        return Math.floor((Date.now() - this.sessionStartTime) / 1000);
    }

    getPendingRequests(): PaymentRequest[] {
        return Array.from(this.paymentRequests.values()).filter(
            (r) => r.status === 'pending'
        );
    }
}
