/**
 * PayStream Client SDK
 * Client-side SDK for consuming PayStream-enabled services
 * 
 * @packageDocumentation
 */

// Main client
export { PayStreamClient } from './PayStreamClient.js';
export type {
    PayStreamClientConfig,
    PayStreamClientEvents,
    WalletAdapter,
} from './PayStreamClient.js';

// Re-export core types
export type {
    ConnectionState,
    ConnectionInfo,
    PaymentDetails,
    PaymentPayload,
    PaymentReceipt,
    PricingModel,
    ClientMetrics,
    PayStreamError,
    PayStreamMessage,
    SessionEndData,
    BalanceUpdateData,
    Hex,
    Address,
    Currency,
    NetworkId,
} from '@paystream/core';

// Version
export const VERSION = '1.0.0';
