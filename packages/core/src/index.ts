/**
 * PayStream Core
 * Dynamic WebSocket Protocol with Nitrolite Payment Channels
 * 
 * @packageDocumentation
 */

// Types
export * from './types/index.js';

// Channel (Nitrolite)
export * from './channel/index.js';

// Payment
export * from './payment/index.js';

// WebSocket
export * from './websocket/index.js';

// Utilities (ENS)
export * from './utils/ENSResolver.js';

// Version
export const VERSION = '1.0.0';
