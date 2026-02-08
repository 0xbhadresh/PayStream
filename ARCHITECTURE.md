# PayStream Protocol - Architecture Document

## 🎯 Overview

**PayStream** is a dynamic WebSocket protocol that integrates Nitrolite (ERC-7824) state channels with x402 payment flows to create **payment-gated, real-time communication channels**. This enables developers to build services where:

- WebSocket connections remain active as long as payments are flowing
- Connections automatically pause/resume based on payment status
- Micropayments happen in real-time without blockchain delays
- Consumer applications can easily integrate via SDK

---

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                              PAYSTREAM PROTOCOL                              │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│  ┌─────────────────┐    ┌──────────────────┐    ┌─────────────────────────┐ │
│  │   Client SDK    │───▶│  PayStream Core  │───▶│    Service Provider     │ │
│  │  (@paystream/   │    │                  │    │     (Your App/API)      │ │
│  │     client)     │    │  ┌───────────┐   │    │                         │ │
│  │                 │    │  │ WebSocket │   │    │  ┌─────────────────┐    │ │
│  │ ┌─────────────┐ │    │  │  Gateway  │   │    │  │ Payment Handler │    │ │
│  │ │   Wallet    │ │    │  └───────────┘   │    │  └─────────────────┘    │ │
│  │ │  Connector  │ │    │        │         │    │            │            │ │
│  │ └─────────────┘ │    │  ┌───────────┐   │    │  ┌─────────────────┐    │ │
│  │                 │    │  │  Payment  │   │    │  │   Business      │    │ │
│  │ ┌─────────────┐ │    │  │ Validator │   │    │  │    Logic        │    │ │
│  │ │  Nitrolite  │ │    │  └───────────┘   │    │  └─────────────────┘    │ │
│  │ │   Channel   │ │    │        │         │    │                         │ │
│  │ └─────────────┘ │    │  ┌───────────┐   │    └─────────────────────────┘ │
│  │                 │    │  │  Session  │   │                                │
│  │ ┌─────────────┐ │    │  │  Manager  │   │    ┌─────────────────────────┐ │
│  │ │   x402      │ │    │  └───────────┘   │    │      ClearNode          │ │
│  │ │  Handler    │ │    │                  │    │  (wss://clearnet...)    │ │
│  │ └─────────────┘ │    └──────────────────┘    └─────────────────────────┘ │
│  └─────────────────┘                                        │               │
│           │                                                 │               │
│           └────────────────────────────────────────────────┘               │
│                         Nitrolite State Channel                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 📦 Package Structure

```
paystream/
├── packages/
│   ├── core/                    # Core protocol implementation
│   │   ├── src/
│   │   │   ├── channel/         # Nitrolite channel management
│   │   │   │   ├── NitroliteChannel.ts
│   │   │   │   ├── SessionManager.ts
│   │   │   │   └── PaymentStream.ts
│   │   │   ├── websocket/       # WebSocket protocol
│   │   │   │   ├── PayStreamSocket.ts
│   │   │   │   ├── MessageRouter.ts
│   │   │   │   └── ConnectionManager.ts
│   │   │   ├── payment/         # Payment handling
│   │   │   │   ├── PaymentGate.ts
│   │   │   │   ├── x402Handler.ts
│   │   │   │   └── MicropaymentEngine.ts
│   │   │   ├── types/           # TypeScript definitions
│   │   │   └── index.ts
│   │   └── package.json
│   │
│   ├── client/                  # Client SDK for consumers
│   │   ├── src/
│   │   │   ├── PayStreamClient.ts
│   │   │   ├── WalletAdapter.ts
│   │   │   └── hooks/           # React hooks (optional)
│   │   └── package.json
│   │
│   ├── server/                  # Server SDK for providers
│   │   ├── src/
│   │   │   ├── PayStreamServer.ts
│   │   │   ├── middleware/
│   │   │   └── integrations/
│   │   └── package.json
│   │
│   └── demo/                    # Demo application
│       ├── client/              # Demo client app
│       └── server/              # Demo server app
│
├── contracts/                   # Smart contracts (if needed)
├── docs/                        # Documentation
└── package.json                 # Monorepo root
```

---

## 🔄 Protocol Flow

### 1. Initial Connection Flow

```
┌──────────┐                    ┌──────────────┐                    ┌────────────┐
│  Client  │                    │  PayStream   │                    │  ClearNode │
└────┬─────┘                    │    Server    │                    └─────┬──────┘
     │                          └──────┬───────┘                          │
     │ 1. Connect WebSocket            │                                  │
     │ ───────────────────────────────▶│                                  │
     │                                 │                                  │
     │ 2. 402 Payment Required         │                                  │
     │ (with payment options)          │                                  │
     │ ◀───────────────────────────────│                                  │
     │                                 │                                  │
     │ 3. Create Nitrolite Channel     │                                  │
     │ ───────────────────────────────────────────────────────────────────▶
     │                                 │                                  │
     │ 4. Channel Created              │                                  │
     │ ◀───────────────────────────────────────────────────────────────────
     │                                 │                                  │
     │ 5. Send Payment Signature       │                                  │
     │ (x402 PAYMENT-SIGNATURE)        │                                  │
     │ ───────────────────────────────▶│                                  │
     │                                 │                                  │
     │ 6. Create App Session           │                                  │
     │                                 │─────────────────────────────────▶│
     │                                 │                                  │
     │ 7. Session Created              │                                  │
     │                                 │◀─────────────────────────────────│
     │                                 │                                  │
     │ 8. WebSocket Active + Streaming │                                  │
     │ ◀──────────────────────────────▶│                                  │
     │                                 │                                  │
```

### 2. Continuous Payment Stream

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         Payment Stream Timeline                          │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  Time ─────────────────────────────────────────────────────────────────▶ │
│                                                                          │
│  ┌─────┐    ┌─────┐    ┌─────┐    ┌─────┐    ┌─────┐                    │
│  │ $1  │    │ $1  │    │ $1  │    │ $1  │    │ $1  │   Micropayments    │
│  └──┬──┘    └──┬──┘    └──┬──┘    └──┬──┘    └──┬──┘                    │
│     │         │         │         │         │                           │
│  ├──┴─────────┴─────────┴─────────┴─────────┴─────────────────────────▶ │
│  │                      WebSocket Active                                 │
│  │                                                                       │
│  │  ┌───────────────────────────────────────────────────────────────┐   │
│  │  │ Data streaming (AI responses, game state, video, etc.)        │   │
│  │  └───────────────────────────────────────────────────────────────┘   │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

### 3. Payment Pause/Resume Flow

```
┌────────────┐                    ┌──────────────┐
│   Client   │                    │   Server     │
└─────┬──────┘                    └──────┬───────┘
      │                                  │
      │ ... Streaming Active ...         │
      │◀────────────────────────────────▶│
      │                                  │
      │ Balance Low Warning              │
      │◀─────────────────────────────────│
      │                                  │
      │ Payment Not Received             │
      │        (within grace period)     │
      │◀─────────────────────────────────│
      │                                  │
      │ 402 Payment Required             │
      │ (Stream Paused)                  │
      │◀─────────────────────────────────│
      │                                  │
      │ Top-up Payment                   │
      │─────────────────────────────────▶│
      │                                  │
      │ Stream Resumed                   │
      │◀────────────────────────────────▶│
      │                                  │
```

---

## 🔌 Integration Patterns

### Pattern 1: AI Agent Services
```typescript
// Server-side: AI service provider
const server = new PayStreamServer({
  pricing: {
    model: 'per-token',
    rate: 0.001, // $0.001 per token
    currency: 'USDC'
  }
});

server.onConnection((client) => {
  const ai = new OpenAIStream();
  
  client.onMessage(async (prompt) => {
    for await (const token of ai.stream(prompt)) {
      client.send(token);
      await client.chargeToken(); // Micropayment per token
    }
  });
});
```

### Pattern 2: Real-time Data Feeds
```typescript
// Client-side: Consuming market data
const client = new PayStreamClient({
  wallet: ethereumWallet,
  maxSpend: '100.00', // Max USDC to spend
});

await client.connect('wss://marketdata.example.com');

client.subscribe('BTC/USD', (price) => {
  console.log('BTC Price:', price);
});

// Billing: $0.001 per message
```

### Pattern 3: Gaming Sessions
```typescript
// Game server with session-based billing
const gameServer = new PayStreamServer({
  pricing: {
    model: 'per-minute',
    rate: 0.05, // $0.05 per minute
    currency: 'USDC'
  }
});

gameServer.onSession((session) => {
  const game = new GameInstance(session.player);
  
  session.onPaymentReceived(() => {
    game.resume();
  });
  
  session.onPaymentPaused(() => {
    game.pause();
  });
});
```

---

## 💳 Payment Models

### 1. Per-Message
```typescript
{
  model: 'per-message',
  rate: 0.001,        // Price per message
  currency: 'USDC',
  minMessages: 10     // Minimum batch
}
```

### 2. Per-Minute
```typescript
{
  model: 'per-minute',
  rate: 0.05,         // Price per minute
  currency: 'USDC',
  billingInterval: 60 // Bill every 60 seconds
}
```

### 3. Per-Byte
```typescript
{
  model: 'per-byte',
  rate: 0.0000001,    // Price per byte
  currency: 'USDC',
  minBytes: 1024      // Minimum 1KB
}
```

### 4. Per-Token (AI specific)
```typescript
{
  model: 'per-token',
  rate: 0.001,        // Price per token
  currency: 'USDC',
  tokenizer: 'gpt-4'  // Tokenizer type
}
```

---

## 🔐 Security Model

### Channel Security (Nitrolite)
- **EIP-712 Signatures**: All messages cryptographically signed
- **State Channels**: Funds locked in smart contracts
- **Dispute Resolution**: On-chain fallback for disputes
- **Multi-sig Support**: Quorum-based consensus

### Transport Security
- **TLS 1.3**: All WebSocket connections encrypted
- **Origin Validation**: CORS policy enforcement
- **Rate Limiting**: DDoS protection
- **JWT Tokens**: Session authentication

### Payment Security (x402)
- **Payment Verification**: Signatures verified before service
- **Settlement Guarantees**: Facilitator-backed settlements
- **Escrow Model**: Funds held until service delivered

---

## 📊 Message Protocol

### WebSocket Message Format
```typescript
interface PayStreamMessage {
  // Header
  type: 'DATA' | 'PAYMENT' | 'CONTROL' | 'ERROR';
  id: string;          // Unique message ID
  timestamp: number;   // Unix timestamp
  
  // Payload
  payload: {
    action: string;
    data: any;
  };
  
  // Signature (Nitrolite)
  sig?: string[];
}
```

### Control Messages
```typescript
// Session Start
{
  type: 'CONTROL',
  payload: {
    action: 'SESSION_START',
    data: {
      appSessionId: '0x...',
      pricing: { model: 'per-message', rate: 0.001 },
      initialBalance: '10.00'
    }
  }
}

// Payment Required
{
  type: 'PAYMENT',
  payload: {
    action: 'PAYMENT_REQUIRED',
    data: {
      amount: '5.00',
      currency: 'USDC',
      reason: 'balance_low',
      deadline: 1234567890
    }
  }
}

// Stream Pause
{
  type: 'CONTROL',
  payload: {
    action: 'STREAM_PAUSED',
    data: {
      reason: 'payment_timeout',
      resumeWith: 'PAYMENT_SIGNATURE'
    }
  }
}
```

---

## 🛠️ Configuration Options

### Client Configuration
```typescript
interface PayStreamClientConfig {
  // Connection
  serverUrl: string;
  autoReconnect: boolean;
  reconnectInterval: number;
  maxReconnectAttempts: number;
  
  // Wallet
  wallet: WalletClient;
  signerAddress: Address;
  
  // Payment
  maxSpend: string;           // Maximum USDC to spend
  autoTopUp: boolean;         // Auto approve payments
  lowBalanceThreshold: string;// Warning threshold
  
  // Channel
  channelId?: string;         // Existing channel ID
  createChannel: boolean;     // Auto create channel
  
  // Events
  onPaymentRequired?: (details: PaymentDetails) => void;
  onBalanceLow?: (balance: string) => void;
  onSessionEnd?: (reason: string) => void;
}
```

### Server Configuration
```typescript
interface PayStreamServerConfig {
  // Server
  port: number;
  host: string;
  
  // Pricing
  pricing: PricingModel;
  
  // Nitrolite
  clearNodeUrl: string;
  applicationDefinition: AppDefinition;
  
  // Limits
  maxConnectionsPerUser: number;
  sessionTimeout: number;
  gracePeriod: number;        // Seconds before pause
  
  // Callbacks
  onNewSession?: (session: PayStreamSession) => void;
  onPaymentReceived?: (session: PayStreamSession, amount: string) => void;
  onSessionEnd?: (session: PayStreamSession, reason: string) => void;
}
```

---

## 📈 Metrics & Monitoring

### Built-in Metrics
```typescript
// Client-side
client.getMetrics();
// {
//   messagesReceived: 1234,
//   messagesSent: 567,
//   bytesReceived: 1048576,
//   bytesSent: 51200,
//   totalSpent: '2.34',
//   sessionDuration: 3600,
//   averageLatency: 45
// }

// Server-side
server.getMetrics();
// {
//   activeSessions: 42,
//   totalRevenue: '1234.56',
//   averageSessionDuration: 1800,
//   messagesPerSecond: 150,
//   paymentsProcessed: 9876
// }
```

---

## 🔄 State Machine

```
┌────────────────────────────────────────────────────────────────────────────┐
│                       PayStream Connection States                          │
├────────────────────────────────────────────────────────────────────────────┤
│                                                                            │
│    ┌───────────┐                                                           │
│    │DISCONNECTED│                                                          │
│    └─────┬─────┘                                                           │
│          │ connect()                                                       │
│          ▼                                                                 │
│    ┌───────────┐                                                           │
│    │CONNECTING │                                                           │
│    └─────┬─────┘                                                           │
│          │ WebSocket Open                                                  │
│          ▼                                                                 │
│    ┌───────────────────┐                                                   │
│    │AWAITING_PAYMENT   │◀────────────┐                                     │
│    │(402 Required)     │             │                                     │
│    └─────┬─────────────┘             │                                     │
│          │ Payment Sent              │ Payment Timeout                     │
│          ▼                           │                                     │
│    ┌───────────────────┐             │                                     │
│    │AUTHENTICATING     │             │                                     │
│    │(Channel Setup)    │             │                                     │
│    └─────┬─────────────┘             │                                     │
│          │ Auth Success              │                                     │
│          ▼                           │                                     │
│    ┌───────────────────┐             │                                     │
│    │ACTIVE             │─────────────┘                                     │
│    │(Streaming)        │                                                   │
│    └─────┬─────┬───────┘                                                   │
│          │     │                                                           │
│          │     │ Balance Low                                               │
│          │     ▼                                                           │
│          │  ┌───────────────────┐                                          │
│          │  │PAUSED             │                                          │
│          │  │(Awaiting Top-up)  │                                          │
│          │  └─────┬─────────────┘                                          │
│          │        │ Payment Received                                       │
│          │        └──────────────────▶ ACTIVE                              │
│          │                                                                 │
│          │ close() / timeout                                               │
│          ▼                                                                 │
│    ┌───────────┐                                                           │
│    │CLOSING    │                                                           │
│    │(Settling) │                                                           │
│    └─────┬─────┘                                                           │
│          │ Settlement Complete                                             │
│          ▼                                                                 │
│    ┌───────────┐                                                           │
│    │CLOSED     │                                                           │
│    └───────────┘                                                           │
│                                                                            │
└────────────────────────────────────────────────────────────────────────────┘
```

---

## 🚀 Getting Started

### Installation
```bash
# Server SDK
npm install @paystream/server

# Client SDK
npm install @paystream/client

# Core (for custom implementations)
npm install @paystream/core
```

### Quick Start - Server
```typescript
import { PayStreamServer } from '@paystream/server';

const server = new PayStreamServer({
  port: 8080,
  pricing: {
    model: 'per-message',
    rate: 0.001,
    currency: 'USDC'
  }
});

server.onConnection((client) => {
  client.send('Welcome to PayStream!');
  
  client.onMessage((data) => {
    // Echo with billing
    client.send(`Echo: ${data}`);
  });
});

server.start();
```

### Quick Start - Client
```typescript
import { PayStreamClient } from '@paystream/client';
import { createWalletClient } from 'viem';

const client = new PayStreamClient({
  serverUrl: 'wss://api.example.com',
  wallet: walletClient,
  maxSpend: '10.00'
});

await client.connect();

client.send('Hello PayStream!');

client.onMessage((data) => {
  console.log('Received:', data);
});
```

---

## 📋 Next Steps

1. **Phase 1**: Core protocol implementation
2. **Phase 2**: Client SDK with wallet integrations
3. **Phase 3**: Server SDK with Express/Fastify middleware
4. **Phase 4**: Demo applications (AI agent, data feed)
5. **Phase 5**: Documentation and developer portal
