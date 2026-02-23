import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load keypair from default path
const KEYPAIR_PATH = path.resolve(process.env.HOME || "", ".config/solana/id.json");
// Or from your candy-backend config if you prefer:
// const KEYPAIR_PATH = path.resolve(__dirname, "../../config/guideSecret.json");

const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const adminKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

// Program IDs
const PNFT_GATE_PROGRAM_ID = new PublicKey("DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8");
const AUCTIONHOUSE_PROGRAM_ID = new PublicKey("ARrGiFxi6EcsLsTBVXxw1D5evXcjyWf2Zy7BezvJE1ct");

// Load IDLs
const pnftGateIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const pnftGateIdl = JSON.parse(fs.readFileSync(pnftGateIdlPath, "utf8"));
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  console.log(`Using admin wallet: ${adminKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(adminKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const pnftGateProgram = new anchor.Program(pnftGateIdl as anchor.Idl, provider) as any;
  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log("\n--- Initializing Auctionhouse & pNFT Gate ---");

  // 1. Initialize Auctionhouse (Fee: 250 = 2.5%, Treasury: Admin)
  const [marketplaceConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("marketplace_config")],
    AUCTIONHOUSE_PROGRAM_ID
  );

  try {
    const configData = await auctionHouseProgram.account.marketplaceConfig.fetch(marketplaceConfig);
    console.log(`Auctionhouse already initialized. Config PDA: ${marketplaceConfig.toBase58()}`);
    console.log(`   Fee BPS: ${configData.feeBasisPoints}, Treasury: ${configData.treasury.toBase58()}`);
  } catch (e) {
    console.log(`Initializing Auctionhouse... Config PDA: ${marketplaceConfig.toBase58()}`);
    const feeBps = 250; // 2.5%

    const tx = await auctionHouseProgram.methods
      .initialize(feeBps)
      .accounts({
        admin: adminKeypair.publicKey,
        marketplaceConfig: marketplaceConfig,
        treasury: adminKeypair.publicKey, // Admin collects fees
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
    
    console.log(`Auctionhouse initialized. TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  }

  // 2. Authorize Auctionhouse in pNFT Gate
  const [gateConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("config_v2")],
    PNFT_GATE_PROGRAM_ID
  );

  console.log(`\nChecking/Creating pNFT Gate Config (${gateConfig.toBase58()})...`);
  try {
    await pnftGateProgram.account.config.fetch(gateConfig);
    console.log("Gate config already initialized.");
  } catch (e) {
    console.log("Initializing new Gate config...");
    const tx = await pnftGateProgram.methods
      .initialize(adminKeypair.publicKey)
      .accounts({
        admin: adminKeypair.publicKey,
        config: gateConfig,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();
    console.log(`Gate config initialized. TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  }

  console.log(`\nAuthorizing Auctionhouse (${AUCTIONHOUSE_PROGRAM_ID.toBase58()}) in pNFT Gate...`);
  try {
    // Current gate config admin must match adminKeypair
    const tx = await pnftGateProgram.methods
      .updateConfig(AUCTIONHOUSE_PROGRAM_ID, null)
      .accounts({
        admin: adminKeypair.publicKey,
        config: gateConfig,
      })
      .rpc();
    console.log(`Authorized! TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e) {
    console.error("Failed to authorize auctionhouse in pNFT Gate.");
    console.error(e);
  }
}

main().catch(console.error);
