import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load seller keypair (the user trying to cancel their listing)
const KEYPAIR_PATH = path.resolve(__dirname, "../../config/temp_receiver.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const sellerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

const AUCTIONHOUSE_PROGRAM_ID = new PublicKey("ARrGiFxi6EcsLsTBVXxw1D5evXcjyWf2Zy7BezvJE1ct");
const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

// MINT of the listed NFT to cancel
const NFT_MINT = new PublicKey("CNADEH7ucKgZXA6CJEmDH81YfW65EhBSUu3cqew9qpSL");

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  console.log(`Using seller wallet: ${sellerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(sellerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log(`\n--- Canceling Listing for NFT ${NFT_MINT.toBase58()} ---\n`);

  const [listingPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("listing"), NFT_MINT.toBuffer()],
    AUCTIONHOUSE_PROGRAM_ID
  );

  try {
    const tx = await auctionHouseProgram.methods
      .cancelListing()
      .accounts({
        seller: sellerKeypair.publicKey,
        mint: NFT_MINT,
        listing: listingPda,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
    
    console.log(`Successfully canceled listing! Rent returned to seller.`);
    console.log(`TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e: any) {
    if (e.message && e.message.includes("Account does not exist")) {
      console.log("Listing not found or already closed.");
    } else {
      console.error("Failed to cancel listing.");
      console.error(e);
    }
  }
}

main().catch(console.error);
