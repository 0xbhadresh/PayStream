/**
 * x402 Handler
 * Implements the x402 HTTP payment protocol for PayStream
 * Reference: https://docs.x402.org/introduction
 */

import type {
    PaymentDetails,
    PaymentPayload,
    PaymentReceipt,
    PaymentScheme,
    Currency,
    NetworkId,
    Address,
    Hex,
    Logger,
} from '../types/index.js';

// ============================================================================
// x402 Protocol Types
// ============================================================================

export interface X402PaymentRequired {
    /** HTTP status */
    status: 402;

    /** Payment options accepted */
    accepts: X402PaymentOption[];

    /** Error message */
    error?: string;

    /** x402 protocol version */
    version: string;
}

export interface X402PaymentOption {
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

export interface X402PaymentSignature {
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

export interface X402SettlementResponse {
    /** Success status */
    success: boolean;

    /** Transaction hash */
    transactionHash?: Hex;

    /** Receipt ID */
    receiptId?: string;

    /** Error message */
    error?: string;
}

// ============================================================================
// Configuration
// ============================================================================

export interface X402HandlerConfig {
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

// ============================================================================
// x402 Handler
// ============================================================================

export class X402Handler {
    private config: X402HandlerConfig;
    private logger: Logger;

    constructor(config: X402HandlerConfig) {
        this.config = {
            ...config,
            version: config.version || '2',
        };
        this.logger = config.logger || console;
    }

    // ==========================================================================
    // Payment Required Response
    // ==========================================================================

    /**
     * Create a 402 Payment Required response
     */
    createPaymentRequired(
        amount: string,
        resource: string,
        timeoutSeconds = 300
    ): X402PaymentRequired {
        const accepts: X402PaymentOption[] = [];

        for (const network of this.config.networks) {
            accepts.push({
                scheme: 'exact',
                network: this.networkToX402Network(network),
                maxAmountRequired: amount,
                resource,
                payTo: this.config.recipient,
                maxTimeoutSeconds: timeoutSeconds,
            });
        }

        return {
            status: 402,
            accepts,
            version: this.config.version!,
        };
    }

    /**
     * Create HTTP headers for 402 response
     */
    createPaymentRequiredHeaders(
        amount: string,
        resource: string
    ): Record<string, string> {
        const paymentRequired = this.createPaymentRequired(amount, resource);

        return {
            'X-Payment-Required': 'true',
            'X-Payment-Version': this.config.version!,
            'X-Payment-Details': Buffer.from(JSON.stringify(paymentRequired)).toString('base64'),
        };
    }

    // ==========================================================================
    // Payment Verification
    // ==========================================================================

    /**
     * Parse payment signature from request header
     */
    parsePaymentSignature(header: string): X402PaymentSignature | null {
        try {
            const decoded = Buffer.from(header, 'base64').toString('utf-8');
            return JSON.parse(decoded) as X402PaymentSignature;
        } catch (error) {
            this.logger.error('Failed to parse payment signature:', error);
            return null;
        }
    }

    /**
     * Verify payment signature with facilitator
     */
    async verifyPayment(
        signature: X402PaymentSignature,
        expectedAmount: string,
        expectedResource: string
    ): Promise<{ valid: boolean; error?: string }> {
        // Basic validation
        if (signature.amount !== expectedAmount) {
            return { valid: false, error: 'Amount mismatch' };
        }

        if (signature.resource !== expectedResource) {
            return { valid: false, error: 'Resource mismatch' };
        }

        if (signature.validUntil < Date.now() / 1000) {
            return { valid: false, error: 'Payment expired' };
        }

        // Verify with facilitator
        try {
            const response = await fetch(`${this.config.facilitatorUrl}/verify`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    x402Version: this.config.version,
                    paymentPayload: signature,
                }),
            });

            if (!response.ok) {
                const error = await response.text();
                return { valid: false, error };
            }

            const result = await response.json();
            return { valid: result.isValid === true };
        } catch (error) {
            this.logger.error('Verification request failed:', error);
            return { valid: false, error: 'Verification request failed' };
        }
    }

    // ==========================================================================
    // Payment Settlement
    // ==========================================================================

    /**
     * Settle payment with facilitator
     */
    async settlePayment(
        signature: X402PaymentSignature
    ): Promise<X402SettlementResponse> {
        try {
            const response = await fetch(`${this.config.facilitatorUrl}/settle`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    x402Version: this.config.version,
                    paymentPayload: signature,
                }),
            });

            if (!response.ok) {
                const error = await response.text();
                return { success: false, error };
            }

            const result = await response.json();
            return {
                success: true,
                transactionHash: result.transactionHash,
                receiptId: result.receiptId,
            };
        } catch (error) {
            this.logger.error('Settlement request failed:', error);
            return { success: false, error: 'Settlement request failed' };
        }
    }

    // ==========================================================================
    // Payment Creation (Client-side)
    // ==========================================================================

    /**
     * Create a payment signature for x402
     */
    async createPaymentSignature(
        signer: { signTypedData: (domain: any, types: any, message: any) => Promise<Hex>; address: Address },
        option: X402PaymentOption,
        amount?: string
    ): Promise<X402PaymentSignature> {
        const paymentAmount = amount || option.maxAmountRequired;
        const nonce = this.generateNonce();
        const validUntil = Math.floor(Date.now() / 1000) + option.maxTimeoutSeconds;

        // EIP-712 Domain
        const domain = {
            name: 'x402',
            version: this.config.version,
            chainId: this.networkToChainId(option.network),
        };

        // EIP-712 Types
        const types = {
            Payment: [
                { name: 'payTo', type: 'address' },
                { name: 'amount', type: 'uint256' },
                { name: 'resource', type: 'string' },
                { name: 'nonce', type: 'string' },
                { name: 'validUntil', type: 'uint256' },
            ],
        };

        // Payment message
        const message = {
            payTo: option.payTo,
            amount: BigInt(paymentAmount),
            resource: option.resource,
            nonce,
            validUntil: BigInt(validUntil),
        };

        const signature = await signer.signTypedData(domain, types, message);

        return {
            scheme: option.scheme,
            network: option.network,
            amount: paymentAmount,
            payTo: option.payTo,
            resource: option.resource,
            nonce,
            validUntil,
            signature,
            payer: signer.address,
        };
    }

    /**
     * Encode payment signature for HTTP header
     */
    encodePaymentSignature(signature: X402PaymentSignature): string {
        return Buffer.from(JSON.stringify(signature)).toString('base64');
    }

    // ==========================================================================
    // Conversion Helpers
    // ==========================================================================

    /**
     * Convert PayStream PaymentDetails to x402 options
     */
    paymentDetailsToX402(details: PaymentDetails): X402PaymentOption[] {
        return details.accepts
            .filter((s) => s.scheme.startsWith('x402'))
            .map((scheme) => ({
                scheme: scheme.scheme === 'x402-exact' ? 'exact' : 'upto',
                network: this.networkToX402Network(scheme.networkId),
                maxAmountRequired: details.amount,
                resource: details.requestId,
                payTo: details.recipient,
                maxTimeoutSeconds: details.deadline - Math.floor(Date.now() / 1000),
            }));
    }

    /**
     * Convert x402 signature to PayStream PaymentPayload
     */
    x402ToPaymentPayload(signature: X402PaymentSignature): PaymentPayload {
        return {
            scheme: {
                scheme: signature.scheme === 'exact' ? 'x402-exact' : 'x402-upto',
                networkId: this.x402NetworkToNetwork(signature.network),
            },
            signature: signature.signature,
            payload: signature,
            timestamp: Date.now(),
        };
    }

    // ==========================================================================
    // Private Helpers
    // ==========================================================================

    private generateNonce(): string {
        return `${Date.now()}-${Math.random().toString(36).substring(2, 15)}`;
    }

    private networkToX402Network(network: NetworkId): string {
        const mapping: Record<NetworkId, string> = {
            ethereum: 'ethereum',
            polygon: 'polygon',
            base: 'base',
            arbitrum: 'arbitrum-one',
            optimism: 'optimism',
            celo: 'celo',
        };
        return mapping[network] || network;
    }

    private x402NetworkToNetwork(network: string): NetworkId {
        const mapping: Record<string, NetworkId> = {
            ethereum: 'ethereum',
            polygon: 'polygon',
            base: 'base',
            'arbitrum-one': 'arbitrum',
            optimism: 'optimism',
            celo: 'celo',
        };
        return mapping[network] || ('ethereum' as NetworkId);
    }

    private networkToChainId(network: string): number {
        const mapping: Record<string, number> = {
            ethereum: 1,
            polygon: 137,
            base: 8453,
            'arbitrum-one': 42161,
            optimism: 10,
            celo: 42220,
        };
        return mapping[network] || 1;
    }

    // ==========================================================================
    // Express Middleware Helper
    // ==========================================================================

    /**
     * Create middleware function for Express/Fastify
     */
    createMiddleware(options: {
        getAmount: (req: any) => string;
        getResource: (req: any) => string;
    }): (req: any, res: any, next: () => void) => Promise<void> {
        return async (req, res, next) => {
            const paymentHeader = req.headers['payment-signature'];

            if (!paymentHeader) {
                // Return 402 Payment Required
                const amount = options.getAmount(req);
                const resource = options.getResource(req);
                const paymentRequired = this.createPaymentRequired(amount, resource);

                res.status(402).json(paymentRequired);
                return;
            }

            // Parse and verify payment
            const signature = this.parsePaymentSignature(paymentHeader);

            if (!signature) {
                res.status(400).json({ error: 'Invalid payment signature' });
                return;
            }

            const amount = options.getAmount(req);
            const resource = options.getResource(req);
            const verification = await this.verifyPayment(signature, amount, resource);

            if (!verification.valid) {
                res.status(402).json({
                    status: 402,
                    error: verification.error,
                    accepts: this.createPaymentRequired(amount, resource).accepts,
                });
                return;
            }

            // Payment verified, settle and continue
            const settlement = await this.settlePayment(signature);

            if (!settlement.success) {
                res.status(402).json({
                    status: 402,
                    error: 'Payment settlement failed',
                    accepts: this.createPaymentRequired(amount, resource).accepts,
                });
                return;
            }

            // Add settlement info to request
            req.paymentReceipt = {
                amount: signature.amount,
                transactionHash: settlement.transactionHash,
                receiptId: settlement.receiptId,
            };

            // Add payment response header
            res.setHeader(
                'PAYMENT-RESPONSE',
                Buffer.from(JSON.stringify(settlement)).toString('base64')
            );

            next();
        };
    }
}
