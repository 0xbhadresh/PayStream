# PayStream Protocol

PayStream is a real-time, **per-message payment streaming protocol** built for the decentralized web. It enables high-frequency, low-latency interactions where value flows as freely as data—allowing developers to monetize APIs, WebSocket streams, and LLM responses with micro-cent precision.

---

## ⚡ Powered by Yellow Network (Nitrolite)

PayStream leverages the **Yellow Network Nitrolite SDK** to bypass the scalability limits of traditional blockchains. By using advanced state channels, PayStream enables:

*   **Zero-Gas Transactions**: Once a channel is open, individual message payments (streaming) occur off-chain with **zero gas fees**.
*   **Instant Finality**: Payments are cryptographically signed and verified instantly by the recipient (Server), allowing for real-time access gating without waiting for block confirmations.
*   **Deep Integration**:
    *   **NitroliteChannel**: We utilize the `@erc7824/nitrolite` SDK to manage the lifecycle of payment channels directly within the WebSocket connection.
    *   **Clearing Layer**: Settlements are aggregated and processed through Yellow's clearing nodes (ClearNode), ensuring efficient on-chain reconciliation only when necessary.

> **Why Yellow?** Traditional payment rails (even on L2s) are too slow and expensive for streaming value at the packet level. Yellow's state channels make "money streaming" viable.

---

## 🌐 ENS Identity Integration

We believe Web3 UX should be human-centric. PayStream integrates the **Ethereum Name Service (ENS)** directly into the core protocol (`@paystream/core`) to provide seamless identity resolution.

*   **Cross-Chain Resolution**: While PayStream runs on high-speed L2s (like Base Sepolia), our core library maintains a lightweight connection to **Ethereum Mainnet** to resolve ENS names.
*   **Identity First**: Users are identified by their primary ENS name (e.g., `vitalik.eth`) instead of raw hex addresses, creating a more social and trusted environment for interactions.
*   **Universal Utilities**: Our SDK exports `resolveENSName` and `resolveENSAddress`, making it easy for any plugin or extension to support human-readable identities.

---

## 🏗️ Architecture

PayStream follows a client-server architecture designed for ease of integration:

1.  **Handshake**: The client connects via WebSocket. The server responds with `SESSION_START`, defining the **Pricing Model** (e.g., `0.000001 USDC/message`).
2.  **Stream & Meter**: As the client sends data (chat messages, API requests), the server meters usage in real-time.
3.  **Payment Request**:
    *   If the user's prepaid balance runs low, the server sends `PAYMENT_REQUIRED`.
    *   The client signs a **Nitrolite State Update** authorizing the transfer.
4.  **Verification**: The server verifies the signature using the `NitroliteChannel` and instantly unlocks continued service.

---

## � Standardizing 402 Payment Required (X402)

PayStream revitalizes the long-dormant **HTTP 402 Payment Required** status code. We implement a standardized protocol for negotiating payments over WebSockets and HTTP:

*   **Automated Negotiation**: When a client accesses a paid resource, the server responds with an **X402 Header/Payload** containing the pricing model, supported tokens (USDC, ETH), and payment channel parameters.
*   **Seamless Handshake**: Client SDKs automatically detect this signal, open the appropriate Nitrolite channel, and sign the required payment—all without interrupting the user flow.
*   **Interoperability**: By adhering to a standard schema, PayStream clients can theoretically pay for any X402-compliant service, creating a universal browser-native wallet for the web.

---

## �🚀 Key Features

*   **Chain Agnostic**: Works on any EVM-compatible chain (Base, Polygon, Arbitrum).
*   **Irreversible Settlement**: Payments are cryptographically signed and final. This eliminates chargeback fraud and settlement risk, allowing providers to offer high-value services instantly without fear of reversal.
*   **Flexible Pricing**: Supports per-message, per-second, or per-byte billing models.
*   **Free Mode**: Integrated "Grace Period" and "Free Mode" for demos and onboarding.
*   **Plug-and-Play**: Ships with a React Client SDK (`@paystream/client/react`) and a Node.js Server SDK (`@paystream/server`).

---

## 🎯 Use Cases

PayStream unlocks new business models where traditional payment gateways (Stripe, Gas Fees) are too slow or expensive.

### 1. Monetized AI Agents & LLMs
Instead of monthly subscriptions, AI providers can charge **per-token generated**.
*   **Flow**: Client connects -> Streams prompt -> PayStream meters usage -> Streaming payment authorizes each chunk of response.
*   **Benefits**: Pay-as-you-go access to premium models (GPT-4, Claude 3) without credit cards or subscriptions.

### 2. High-Frequency API Gateways
Developers can expose microservices (e.g., stock tickers, weather data, crypto prices) and charge **per-request** instantly.
*   **Flow**: WebSocket connection opens -> Client requests data packet -> Micro-payment settled off-chain -> Data delivered.
*   **Benefits**: Eliminate DDOS risks (spam becomes expensive) and monetize granularity that was previously impossible.

### 3. Decentralized Content Streaming
Video or audio platforms can charge **per-second of playback**.
*   **Flow**: Viewer connects -> Stream starts -> Payment channel streams value alongside media -> Content stops if payment stops.
*   **Benefits**: Creators get paid in real-time. No platform middleman taking 30%.

### 4. Machine-to-Machine (M2M) Economy
Autonomous agents and IoT devices can trade resources (bandwidth, storage, compute) autonomously.
*   **Flow**: Sensor uploads data -> Aggregator pays per KB -> Smart contract finalizes settlement later.
*   **Benefits**: Trustless resource sharing between devices without human intervention.

