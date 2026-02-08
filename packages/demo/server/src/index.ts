import { PayStreamServer } from '@paystream/server';
import dotenv from 'dotenv';

dotenv.config();

const PORT = process.env.PORT ? parseInt(process.env.PORT) : 8080;

// Initialize Server
const server = new PayStreamServer({
    port: PORT,
    recipient: '0x1234567890123456789012345678901234567890', // Demo recipient
    networks: ['base'],
    pricing: {
        model: 'per-message',
        rate: '0', // FREE for demo
        currency: 'USDC',
    },
    gracePeriod: 3600, // 1 hour free trial
    facilitatorUrl: process.env.FACILITATOR_URL,
    clearNodeUrl: process.env.CLEARNODE_URL,
    logger: console,
});

server.on('listening', (port) => {
    console.log(`🚀 Demo PayStream Server running on port ${port}`);
    console.log(`ℹ️  Running in FREE DEMO mode.`);
});

server.on('connection', (client) => {
    console.log(`Client connected: ${client.id}`);

    // Custom logic
    client.send('Welcome to the PayStream Echo Demo! Messages are FREE.');
});

server.on('message', (client, data) => {
    console.log(`Received from ${client.id}:`, data);

    // Echo back
    client.send(`Echo: ${data}`);
});

server.on('payment:received', (client, amount) => {
    console.log(`💰 Payment received from ${client.id}: ${amount} USDC`);
    client.send('Payment received! Thank you.');
});

server.on('disconnection', (client) => {
    console.log(`Client disconnected: ${client.id}`);
});

server.start().catch((err) => {
    console.error('Failed to start server:', err);
});
