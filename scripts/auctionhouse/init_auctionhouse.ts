import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const KEYPAIR_PATH = path.resolve(process.env.HOME || "", ".config/solana/id.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const adminKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

import { AUCTIONHOUSE_PROGRAM_ID as AH_ID_STR, SOLANA_RPC as AH_RPC } from "../../config/config.js";
const AUCTIONHOUSE_PROGRAM_ID = new PublicKey(AH_ID_STR);
const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

async function main() {
  const connection = new Connection(AH_RPC, "confirmed");
  console.log(`Using admin wallet: ${adminKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(adminKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log("\n--- Initializing Marketplace ---");

  const [marketplaceConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("marketplace_config")],
    AUCTIONHOUSE_PROGRAM_ID
  );

  try {
    const configData = await auctionHouseProgram.account.marketplaceConfig.fetch(marketplaceConfig);
    console.log(`Marketplace already initialized. Config PDA: ${marketplaceConfig.toBase58()}`);
    console.log(`   Fee BPS: ${configData.feeBasisPoints}, Treasury: ${configData.treasury.toBase58()}`);
  } catch (e) {
    console.log(`Initializing Marketplace... Config PDA: ${marketplaceConfig.toBase58()}`);
    const feeBps = 250; // 2.5%

    const tx = await auctionHouseProgram.methods
      .initialize(feeBps)
      .accounts({
        admin: adminKeypair.publicKey,
        marketplaceConfig: marketplaceConfig,
        treasury: adminKeypair.publicKey,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();

    console.log(`Marketplace initialized! TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  }
}

main().catch(console.error);
