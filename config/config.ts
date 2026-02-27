import 'dotenv/config';
import { Connection, Keypair } from "@solana/web3.js";
import { Metaplex, keypairIdentity } from "@metaplex-foundation/js";
import { readFileSync, writeFileSync } from "fs";
import { fileURLToPath } from "url";
import { dirname, join } from "path";
import secret from './guideSecret.json' with { type: 'json' };
import cache from './cache.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const COLLECTION_CONFIG_PATH = join(__dirname, 'collectionconfig.json');

// Read collection config (auto-populated by create scripts)
function loadCollectionConfig(): { collectionNftMint: string; candyMachineId: string } {
    try {
        const raw = readFileSync(COLLECTION_CONFIG_PATH, 'utf-8');
        return JSON.parse(raw);
    } catch {
        return { collectionNftMint: '', candyMachineId: '' };
    }
}

const collectionConfig = loadCollectionConfig();

export const QUICKNODE_RPC = process.env.HELIUS_RPC_URL || 'https://api.devnet.solana.com';
export const SOLANA_RPC = process.env.SOLANA_RPC_URL || 'https://api.devnet.solana.com';
export const SOLANA_CONNECTION = new Connection(QUICKNODE_RPC, { commitment: 'finalized' });

// Declare Variables
export const WALLET = Keypair.fromSecretKey(new Uint8Array(secret));
export const COLLECTION_METADATA_URI = (cache.uploadedUris as Record<string, string>)['collection.json'] || '';
export const COLLECTION_NFT_MINT = collectionConfig.collectionNftMint;
export const CANDY_MACHINE_ID = collectionConfig.candyMachineId;
export const PNFT_GATE_PROGRAM_ID = process.env.PNFT_GATE_PROGRAM_ID || 'DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8';
export const AUCTIONHOUSE_PROGRAM_ID = process.env.AUCTIONHOUSE_PROGRAM_ID || 'ARrGiFxi6EcsLsTBVXxw1D5evXcjyWf2Zy7BezvJE1ct';

// Helper to update collectionconfig.json (called by create scripts)
export function updateCollectionConfig(key: 'collectionNftMint' | 'candyMachineId', value: string): void {
    const current = loadCollectionConfig();
    current[key] = value;
    writeFileSync(COLLECTION_CONFIG_PATH, JSON.stringify(current, null, 2) + '\n');
    console.log(`\nAuto-saved ${key} to collectionconfig.json`);
}

// Establish Metaplex instance
export const METAPLEX = Metaplex.make(SOLANA_CONNECTION)
    .use(keypairIdentity(WALLET));
