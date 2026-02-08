/**
 * PayStream Server SDK
 * Server-side SDK for building payment-gated WebSocket services
 * 
 * @packageDocumentation
 */

export { PayStreamServer } from './PayStreamServer.js';
export type {
    PayStreamServerConfig,
    PayStreamConnection,
    PayStreamServerEvents,
} from './PayStreamServer.js';

// Re-export core types relevant for server
export type {
    PricingModel,
    PaymentDetails,
    PaymentPayload,
    PricingModelType,
    ConnectionState,
    ServerMetrics,
} from '@paystream/core';
