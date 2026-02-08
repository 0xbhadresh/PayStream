# PayStream Protocol

**PayStream** is a dynamic WebSocket protocol that integrates Nitrolite (ERC-7824) state channels with x402 payment flows to create payment-gated, real-time communication channels.

## Features

- ⚡ **Real-time Micropayments**: Pay per message, byte, or minute without blockchain latency.
- 🔌 **Dynamic WebSocket**: Connections automatically pause/resume based on payment status.
- 🧩 **Modular SDKs**: Ready-to-use Client (React) and Server (Node.js) packages.
- 🛡️ **Secure**: Built on ERC-7824 state channels and standard cryptographic signatures.

## Packages

- **`@paystream/core`**: Core protocol implementation, types, and logic.
- **`@paystream/client`**: Client-side SDK with React hooks for easy integration.
- **`@paystream/server`**: Server-side SDK for monetizing WebSocket connections.

## Quick Start (Demo)

This repository includes a demo chat application where every message sent costs a micropayment.

### 1. Install Dependencies

```bash
npm install
```

### 2. Build Packages

```bash
npm run build
```

### 3. Start Demo Server

Terminal 1:
```bash
npm run demo:server
```

### 4. Start Demo Client
Terminal 2:
```bash
npm run demo:client
```

Open http://localhost:3000 to interact with the demo!

### Configuration (Optional)

The demo runs in "Grace Period" mode by default (free trial). To enable real payments:

1.  Copy `.env.example` to `.env` in `packages/demo/client` and set `VITE_CLEARNODE_URL`.
2.  Fund your account on Yellow Network.

## Architecture

See [ARCHITECTURE.md](./ARCHITECTURE.md) for a deep dive into the protocol design.
