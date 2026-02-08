import { createPublicClient, http, type Address } from 'viem';
import { mainnet } from 'viem/chains';

// Using public RPC for ENS resolution
const client = createPublicClient({
    chain: mainnet,
    transport: http()
});

/**
 * Resolve an Ethereum address to an ENS name
 */
export async function resolveENSName(address: string): Promise<string | null> {
    try {
        return await client.getEnsName({ address: address as Address });
    } catch (e) {
        // Silent fail for offline/error cases
        return null;
    }
}

/**
 * Resolve an ENS name to an Ethereum address
 */
export async function resolveENSAddress(name: string): Promise<string | null> {
    try {
        const addr = await client.getEnsAddress({ name: name });
        return addr || null;
    } catch (e) {
        return null;
    }
}
