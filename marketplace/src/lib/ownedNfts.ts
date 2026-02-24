import { PublicKey, Connection } from "@solana/web3.js";
import { RPC_ENDPOINT, METADATA_PROGRAM_ID } from "./constants";

const HELIUS_RPC = "https://devnet.helius-rpc.com/?api-key=61cc8843-f691-419c-86a2-ca23d79b425b";
const COLLECTION_MINT = "AboqEttcZadJZk98yZdbcing5DgXT3yN6oJn8HuqqHGZ";
const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

export interface OwnedNft {
  mint: string;
  name: string;
  image: string;
  state: "UNLOCKED" | "LOCKED" | "LISTED" | "UNKNOWN";
}

function findAta(mint: PublicKey, owner: PublicKey): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ATA_PROGRAM_ID
  );
  return ata;
}

/**
 * Fetch all pNFTs owned by a wallet from our collection using Helius DAS API
 */
export async function fetchOwnedNfts(walletAddress: string): Promise<OwnedNft[]> {
  try {
    const response = await fetch(HELIUS_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "query-user-nfts",
        method: "searchAssets",
        params: {
          ownerAddress: walletAddress,
          grouping: ["collection", COLLECTION_MINT],
          page: 1,
          limit: 1000,
        },
      }),
    });

    const data = await response.json();
    const items = data.result?.items || [];

    // Fetch token record states in parallel
    const connection = new Connection(RPC_ENDPOINT, "confirmed");
    const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);
    const owner = new PublicKey(walletAddress);

    const nfts: OwnedNft[] = await Promise.all(
      items.map(async (item: any) => {
        let state: OwnedNft["state"] = "UNKNOWN";
        try {
          const mint = new PublicKey(item.id);
          const ata = findAta(mint, owner);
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
          if (info && info.data.length >= 3) {
            const s = info.data[2]; // byte 0=key, 1=bump, 2=state
            if (s === 0) state = "UNLOCKED";
            else if (s === 1) state = "LOCKED";
          }
        } catch (e) {
          console.error("Error fetching token record for", item.id, e);
        }

        return {
          mint: item.id,
          name: item.content?.metadata?.name || "Unknown NFT",
          image: item.content?.links?.image || item.content?.files?.[0]?.uri || "",
          state,
        };
      })
    );

    return nfts;
  } catch (error) {
    console.error("Error fetching NFTs:", error);
    return [];
  }
}
