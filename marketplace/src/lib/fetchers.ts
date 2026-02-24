import { Connection, PublicKey } from "@solana/web3.js";
import { AUCTIONHOUSE_PROGRAM_ID, METADATA_PROGRAM_ID, RPC_ENDPOINT } from "./constants";

export interface Listing {
  pubkey: string;
  seller: string;
  mint: string;
  price: number; // in SOL
  createdAt: number;
}

export interface NftMetadata {
  name: string;
  symbol: string;
  uri: string;
  image: string;
}

/**
 * Fetch all active listings from the auctionhouse program
 */
export async function fetchAllListings(): Promise<Listing[]> {
  const connection = new Connection(RPC_ENDPOINT, "confirmed");
  const programId = new PublicKey(AUCTIONHOUSE_PROGRAM_ID);

  // Listing discriminator: first 8 bytes of sha256("account:Listing")
  const accounts = await connection.getProgramAccounts(programId, {
    filters: [
      { dataSize: 89 }, // 8 + 32 + 32 + 8 + 8 + 1
    ],
  });

  const listings: Listing[] = [];

  for (const { pubkey, account } of accounts) {
    try {
      const data = account.data;
      // Skip 8-byte discriminator
      const seller = new PublicKey(data.subarray(8, 40)).toBase58();
      const mint = new PublicKey(data.subarray(40, 72)).toBase58();
      const priceBN = data.readBigUInt64LE(72);
      const createdAt = Number(data.readBigInt64LE(80));

      listings.push({
        pubkey: pubkey.toBase58(),
        seller,
        mint,
        price: Number(priceBN) / 1e9, // lamports to SOL
        createdAt,
      });
    } catch {
      // skip malformed accounts
    }
  }

  return listings.sort((a, b) => b.createdAt - a.createdAt);
}

/**
 * Fetch metadata JSON for an NFT
 */
export async function fetchNftMetadata(mintStr: string): Promise<NftMetadata> {
  const connection = new Connection(RPC_ENDPOINT, "confirmed");
  const mint = new PublicKey(mintStr);
  const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);

  const [metadataPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), metaProgramId.toBuffer(), mint.toBuffer()],
    metaProgramId
  );

  const accountInfo = await connection.getAccountInfo(metadataPda);
  if (!accountInfo) {
    return { name: "Unknown", symbol: "", uri: "", image: "" };
  }

  // Parse on-chain metadata (simplified):
  // key(1) + update_auth(32) + mint(32) + name(36) + symbol(14) + uri(204)
  const data = accountInfo.data;
  const nameLen = data.readUInt32LE(65);
  const name = data.subarray(69, 69 + nameLen).toString("utf8").replace(/\0/g, "").trim();

  const symbolStart = 69 + 32;
  const symbolLen = data.readUInt32LE(symbolStart);
  const symbol = data.subarray(symbolStart + 4, symbolStart + 4 + symbolLen).toString("utf8").replace(/\0/g, "").trim();

  const uriStart = symbolStart + 4 + 10;
  const uriLen = data.readUInt32LE(uriStart);
  const uri = data.subarray(uriStart + 4, uriStart + 4 + uriLen).toString("utf8").replace(/\0/g, "").trim();

  // Fetch the off-chain JSON to get image URL
  let image = "";
  if (uri) {
    try {
      const res = await fetch(uri);
      const json = await res.json();
      image = json.image || "";
    } catch {
      // ignore fetch errors
    }
  }

  return { name, symbol, uri, image };
}

/**
 * Fetch token record state for an NFT + owner
 * Returns "UNLOCKED" | "LOCKED" | "LISTED" | "UNKNOWN"
 */
export async function fetchTokenState(mintStr: string, ownerStr: string): Promise<string> {
  const connection = new Connection(RPC_ENDPOINT, "confirmed");
  const mint = new PublicKey(mintStr);
  const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);

  // Get ATA
  const { getAssociatedTokenAddress } = await import("@solana/spl-token");
  const owner = new PublicKey(ownerStr);
  const ata = await getAssociatedTokenAddress(mint, owner);

  const [tokenRecord] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("metadata"),
      metaProgramId.toBuffer(),
      mint.toBuffer(),
      Buffer.from("token_record"),
      ata.toBuffer(),
    ],
    metaProgramId
  );

  const info = await connection.getAccountInfo(tokenRecord);
  if (!info || info.data.length < 3) return "UNKNOWN";

  const state = info.data[2];
  if (state === 0) return "UNLOCKED";
  if (state === 1) return "LISTED";
  if (state === 2) return "LOCKED";
  return "UNKNOWN";
}
