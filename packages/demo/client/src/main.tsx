import React, { useState, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom/client';
import {
    PayStreamProvider,
    usePayStreamConnection,
    usePayStreamSession,
    usePayStreamMessaging,
    usePayStreamPayments,
    WalletAdapter
} from '@paystream/client/react';
import { createWalletClient, createPublicClient, http, custom, type Address, type Hex } from 'viem';
import { baseSepolia, mainnet } from 'viem/chains';

// ============================================================================
// Styles & Components
// ============================================================================

const styles = {
    container: {
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #1a1a2e 0%, #16213e 100%)',
        color: '#fff',
        fontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    },
    card: {
        width: '100%',
        maxWidth: '800px',
        height: '600px',
        background: 'rgba(255, 255, 255, 0.05)',
        backdropFilter: 'blur(10px)',
        borderRadius: '24px',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        display: 'flex',
        flexDirection: 'column' as const,
        overflow: 'hidden',
        boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
    },
    header: {
        padding: '24px',
        borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: 'rgba(0, 0, 0, 0.2)',
    },
    title: {
        fontSize: '20px',
        fontWeight: 600,
        background: 'linear-gradient(90deg, #4facfe 0%, #00f2fe 100%)',
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        letterSpacing: '-0.5px',
    },
    statusBadge: (status: string) => ({
        padding: '6px 12px',
        borderRadius: '20px',
        fontSize: '12px',
        fontWeight: 500,
        background: status === 'active' ? 'rgba(0, 255, 128, 0.1)' : 'rgba(255, 255, 255, 0.1)',
        color: status === 'active' ? '#00ff80' : '#aaa',
        border: `1px solid ${status === 'active' ? 'rgba(0, 255, 128, 0.2)' : 'rgba(255, 255, 255, 0.1)'}`,
        textTransform: 'uppercase' as const,
    }),
    metrics: {
        display: 'flex',
        gap: '24px',
        padding: '16px 24px',
        background: 'rgba(0, 0, 0, 0.1)',
        fontSize: '14px',
    },
    metricItem: {
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '4px',
    },
    metricLabel: {
        color: '#888',
        fontSize: '11px',
        textTransform: 'uppercase' as const,
        letterSpacing: '0.5px',
    },
    metricValue: {
        color: '#fff',
        fontWeight: 600,
        fontFamily: 'monospace',
    },
    chatArea: {
        flex: 1,
        padding: '24px',
        overflowY: 'auto' as const,
        display: 'flex',
        flexDirection: 'column' as const,
        gap: '12px',
    },
    message: (isUser: boolean) => ({
        maxWidth: '70%',
        padding: '12px 16px',
        borderRadius: '16px',
        borderBottomLeftRadius: isUser ? '16px' : '4px',
        borderBottomRightRadius: isUser ? '4px' : '16px',
        background: isUser ? '#4facfe' : 'rgba(255, 255, 255, 0.08)',
        alignSelf: isUser ? 'flex-end' : 'flex-start',
        boxShadow: '0 4px 6px rgba(0, 0, 0, 0.1)',
        lineHeight: '1.5',
        fontSize: '14px',
    }),
    paymentAlert: {
        margin: '0 24px 16px',
        padding: '16px',
        background: 'rgba(255, 179, 0, 0.1)',
        border: '1px solid rgba(255, 179, 0, 0.3)',
        borderRadius: '12px',
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    payButton: {
        background: '#ffb300',
        color: '#000',
        border: 'none',
        padding: '8px 16px',
        borderRadius: '8px',
        fontWeight: 600,
        cursor: 'pointer',
        fontSize: '13px',
        transition: 'all 0.2s',
    },
    inputArea: {
        padding: '24px',
        background: 'rgba(0, 0, 0, 0.2)',
        borderTop: '1px solid rgba(255, 255, 255, 0.1)',
        display: 'flex',
        gap: '12px',
    },
    input: {
        flex: 1,
        background: 'rgba(255, 255, 255, 0.05)',
        border: '1px solid rgba(255, 255, 255, 0.1)',
        padding: '12px 16px',
        borderRadius: '12px',
        color: '#fff',
        fontSize: '14px',
        outline: 'none',
        transition: 'border-color 0.2s',
    },
    sendButton: (disabled: boolean) => ({
        background: disabled ? 'rgba(255, 255, 255, 0.1)' : 'linear-gradient(90deg, #4facfe 0%, #00f2fe 100%)',
        color: disabled ? '#666' : '#fff',
        border: 'none',
        padding: '0 24px',
        borderRadius: '12px',
        fontWeight: 600,
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'transform 0.1s',
    }),
};

// ============================================================================
// Logic
// ============================================================================

function useBrowserWallet() {
    const [wallet, setWallet] = useState<WalletAdapter | null>(null);
    const [error, setError] = useState<string>('');
    const [isConnecting, setIsConnecting] = useState(false);
    const [ensName, setEnsName] = useState<string | null>(null);

    const connect = async () => {
        if (typeof window === 'undefined' || !(window as any).ethereum) {
            setError('MetaMask not found. Please install it.');
            return;
        }

        try {
            setIsConnecting(true);
            setError('');

            const client = createWalletClient({
                chain: baseSepolia,
                transport: custom((window as any).ethereum)
            });

            const [address] = await client.requestAddresses();

            // Resolve ENS on Mainnet
            try {
                const publicClient = createPublicClient({
                    chain: mainnet,
                    transport: http()
                });
                publicClient.getEnsName({ address }).then(name => {
                    if (name) setEnsName(name);
                }).catch(err => console.error('ENS resolution failed', err));
            } catch (e) {
                console.warn('ENS setup failed', e);
            }

            // Enforce Base Sepolia
            try {
                await client.switchChain({ id: baseSepolia.id });
            } catch (e) {
                try {
                    await client.addChain({ chain: baseSepolia });
                } catch (addError) {
                    console.error("Failed to setup chain", addError);
                    // Continue, maybe user switches manually
                }
            }

            setWallet({
                address: address,
                signMessage: async (msg) => {
                    return await client.signMessage({ account: address, message: msg });
                },
                signTypedData: async (domain, types, message) => {
                    const primaryType = Object.keys(types)[0];
                    return await client.signTypedData({
                        account: address,
                        domain,
                        types,
                        primaryType,
                        message
                    });
                },
                getChainId: async () => {
                    return await client.getChainId();
                }
            });
        } catch (e: any) {
            console.error("Wallet connection failed", e);
            setError(e.message || 'Connection failed');
        } finally {
            setIsConnecting(false);
        }
    };

    useEffect(() => {
        connect();
    }, []);

    return { wallet, connect, error, isConnecting, ensName };
}

function ChatRoom({ ensName }: { ensName: string | null }) {
    const { connected, state } = usePayStreamConnection();
    const { balance, pricing, metrics } = usePayStreamSession();
    const { send, lastMessage } = usePayStreamMessaging();
    const { paymentRequired, pay, isPaying } = usePayStreamPayments();

    const [input, setInput] = useState('');
    const [logs, setLogs] = useState<{ sender: 'user' | 'server', text: string }[]>([]);
    const scrollRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (lastMessage) {
            setLogs(prev => [...prev, { sender: 'server', text: String(lastMessage) }]);
        }
    }, [lastMessage]);

    useEffect(() => {
        if (scrollRef.current) {
            scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
        }
    }, [logs]);

    const handleSend = () => {
        if (!input.trim()) return;
        send(input);
        setLogs(prev => [...prev, { sender: 'user', text: input }]);
        setInput('');
    };

    return (
        <div style={styles.container}>
            <div style={styles.card}>
                <div style={styles.header}>
                    <div style={styles.title}>PayStream Protocol</div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        {ensName && (
                            <div style={{
                                padding: '6px 12px',
                                background: 'rgba(255, 255, 255, 0.1)',
                                borderRadius: '20px',
                                fontSize: '12px',
                                fontWeight: 600,
                                color: '#4facfe',
                                border: '1px solid rgba(79, 172, 254, 0.3)'
                            }}>
                                {ensName}
                            </div>
                        )}
                        <div style={styles.statusBadge(state)}>{state.replace('_', ' ')}</div>
                    </div>
                </div>

                <div style={styles.metrics}>
                    <div style={styles.metricItem}>
                        <span style={styles.metricLabel}>Balance</span>
                        <span style={styles.metricValue}>{parseFloat(balance).toFixed(6)} USDC</span>
                    </div>
                    <div style={styles.metricItem}>
                        <span style={styles.metricLabel}>Cost</span>
                        <span style={styles.metricValue}>{pricing?.rate || '0'} / {pricing?.model?.replace('per-', '') || 'msg'}</span>
                    </div>
                    <div style={styles.metricItem}>
                        <span style={styles.metricLabel}>Spent</span>
                        <span style={styles.metricValue}>{metrics?.totalSpent || '0'} USDC</span>
                    </div>
                    <div style={styles.metricItem}>
                        <span style={styles.metricLabel}>Session</span>
                        <span style={styles.metricValue}>{metrics?.sessionDuration || 0}s</span>
                    </div>
                </div>

                <div style={styles.chatArea} ref={scrollRef}>
                    {logs.length === 0 && (
                        <div style={{ textAlign: 'center', color: 'rgba(255,255,255,0.3)', marginTop: 40 }}>
                            Start chatting to stream payments...
                        </div>
                    )}
                    {logs.map((log, i) => (
                        <div key={i} style={styles.message(log.sender === 'user')}>
                            {log.text}
                        </div>
                    ))}
                </div>

                {paymentRequired && (
                    <div style={styles.paymentAlert}>
                        <div>
                            <strong style={{ color: '#ffb300' }}>Payment Required</strong>
                            <div style={{ fontSize: '13px', opacity: 0.8 }}>
                                {paymentRequired.amount} {paymentRequired.currency} needed to continue
                            </div>
                        </div>
                        <button
                            onClick={pay}
                            disabled={isPaying}
                            style={styles.payButton}
                            onMouseOver={(e) => (e.currentTarget.style.opacity = '0.9')}
                            onMouseOut={(e) => (e.currentTarget.style.opacity = '1')}
                        >
                            {isPaying ? 'Signing...' : 'Approve Pay'}
                        </button>
                    </div>
                )}

                <div style={styles.inputArea}>
                    <input
                        value={input}
                        onChange={e => setInput(e.target.value)}
                        placeholder="Type a message (Costs 0.000001 USDC)..."
                        disabled={!connected}
                        style={styles.input}
                        onKeyDown={e => e.key === 'Enter' && handleSend()}
                        onFocus={(e) => (e.currentTarget.style.borderColor = '#4facfe')}
                        onBlur={(e) => (e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.1)')}
                    />
                    <button
                        onClick={handleSend}
                        disabled={!connected}
                        style={styles.sendButton(!connected)}
                        onMouseOver={(e) => !(!connected) && (e.currentTarget.style.transform = 'translateY(-1px)')}
                        onMouseOut={(e) => !(!connected) && (e.currentTarget.style.transform = 'translateY(0)')}
                    >
                        Send
                    </button>
                </div>
            </div>
        </div>
    );
}

function App() {
    const { wallet, connect, error, isConnecting, ensName } = useBrowserWallet();
    const [mounted, setMounted] = useState(false);

    useEffect(() => setMounted(true), []);

    if (!mounted) return null;

    if (!wallet) {
        return (
            <div style={styles.container}>
                <div style={{ ...styles.card, height: 'auto', padding: '40px', alignItems: 'center', textAlign: 'center' }}>
                    <h2 style={{ ...styles.title, fontSize: '24px', marginBottom: '16px' }}>Connect Wallet</h2>
                    <p style={{ color: '#888', marginBottom: '24px' }}>Please connect your Web3 wallet to access the PayStream demo.</p>

                    {error && (
                        <div style={{
                            color: '#ff4444',
                            background: 'rgba(255, 68, 68, 0.1)',
                            padding: '12px',
                            borderRadius: '8px',
                            marginBottom: '24px',
                            fontSize: '14px',
                            maxWidth: '100%'
                        }}>
                            {error}
                        </div>
                    )}

                    <button
                        onClick={connect}
                        disabled={isConnecting}
                        style={{
                            background: isConnecting ? '#ccc' : 'linear-gradient(90deg, #4facfe 0%, #00f2fe 100%)',
                            border: 'none',
                            padding: '12px 32px',
                            borderRadius: '12px',
                            color: '#fff',
                            fontWeight: 600,
                            cursor: isConnecting ? 'wait' : 'pointer',
                            fontSize: '16px',
                            boxShadow: '0 4px 15px rgba(0, 242, 254, 0.3)',
                            transition: 'transform 0.2s',
                            opacity: isConnecting ? 0.7 : 1
                        }}
                        onMouseOver={(e) => !isConnecting && (e.currentTarget.style.transform = 'scale(1.05)')}
                        onMouseOut={(e) => !isConnecting && (e.currentTarget.style.transform = 'scale(1)')}
                    >
                        {isConnecting ? 'Connecting...' : 'Connect MetaMask'}
                    </button>

                    <div style={{ fontSize: '12px', color: '#666', marginTop: '24px' }}>
                        Supports MetaMask, Rabin, and other injected wallets
                    </div>
                </div>
            </div>
        );
    }

    return (
        <PayStreamProvider
            config={{
                serverUrl: import.meta.env.VITE_SERVER_URL || 'ws://localhost:8080',
                maxSpend: '10000000000000000000', // 10 ETH in wei
                autoApprove: true,
                clearNodeUrl: import.meta.env.VITE_CLEARNODE_URL,
                facilitatorUrl: import.meta.env.VITE_FACILITATOR_URL,
            }}
            wallet={wallet}
            autoConnect={true}
        >
            <ChatRoom ensName={ensName} />
        </PayStreamProvider>
    );
}

ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);
