/**
 * PayStream Client - React Integration
 * React hooks and components for PayStream
 */

// Export hooks
export {
    PayStreamProvider,
    usePayStream,
    usePayStreamConnection,
    usePayStreamSession,
    usePayStreamMessaging,
    usePayStreamPayments,
    usePayStreamSubscription,
    usePayStreamMetrics,
    usePayStreamErrors,
} from './hooks/usePayStream.js';

// Re-export client
export { PayStreamClient } from './PayStreamClient.js';
export type { PayStreamClientConfig, WalletAdapter } from './PayStreamClient.js';
