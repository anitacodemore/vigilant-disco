import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { BN } from "bn.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load seller keypair (must be a wallet that actually owns a locked pNFT)
const KEYPAIR_PATH = path.resolve(__dirname, "../../config/temp_receiver.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const sellerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

const AUCTIONHOUSE_PROGRAM_ID = new PublicKey("ARrGiFxi6EcsLsTBVXxw1D5evXcjyWf2Zy7BezvJE1ct");
const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

// MINT of the locked NFT to list
// From mintedNfts.json: #19 owned by bF8CjfLX2y8VXRk8ejaCWFRhLycY22PXGoXZ1NvLC7p
const NFT_MINT = new PublicKey("CNADEH7ucKgZXA6CJEmDH81YfW65EhBSUu3cqew9qpSL");
const LIST_PRICE_SOL = 0.5; // List for 0.5 SOL

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  console.log(`Using seller wallet: ${sellerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(sellerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log(`\n--- Listing NFT ${NFT_MINT.toBase58()} ---\n`);

  const sellerToken = await getAssociatedTokenAddress(NFT_MINT, sellerKeypair.publicKey);

  const [listingPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("listing"), NFT_MINT.toBuffer()],
    AUCTIONHOUSE_PROGRAM_ID
  );

  const priceLamports = new BN(LIST_PRICE_SOL * anchor.web3.LAMPORTS_PER_SOL);

  try {
    const tx = await auctionHouseProgram.methods
      .listNft(priceLamports)
      .accounts({
        seller: sellerKeypair.publicKey,
        mint: NFT_MINT,
        sellerToken: sellerToken,
        listing: listingPda,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
    
    console.log(`Successfully listed NFT for ${LIST_PRICE_SOL} SOL!`);
    console.log(`Listing PDA: ${listingPda.toBase58()}`);
    console.log(`TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e) {
    console.error("Failed to list NFT.");
    console.error(e);
  }
}

main().catch(console.error);
