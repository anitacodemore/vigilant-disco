import { 
  Connection, 
  Keypair, 
  PublicKey, 
  SystemProgram
} from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
const { Program, AnchorProvider, Wallet } = anchor;
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);

async function main() {
  const connection = new Connection(SOLANA_RPC, "confirmed");
  
  const keypairPath = path.resolve(__dirname, "../config/guideSecret.json");
  const keypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(keypairPath, "utf-8")))
  );
  
  const wallet = new Wallet(keypair);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

  const idlPath = path.resolve(__dirname, "../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  const [configPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("config_v2")],
    PROGRAM_ID
  );

  console.log(`Config PDA: ${configPda.toBase58()}`);
  console.log(`Admin wallet: ${keypair.publicKey.toBase58()}`);
  
  // Try to initialize first
  try {
    const txSignature = await program.methods.initialize!(keypair.publicKey)
      .accounts({
        config: configPda,
        admin: keypair.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([keypair])
      .rpc();

    console.log(`Initialized! TX: ${txSignature}`);
    return;
  } catch (e: any) {
    if (!e.message.includes("already in use")) {
      console.error("Init failed:", e.message);
      return;
    }
  }

  // Config already exists -- check if admin matches, update if not
  console.log("Config already exists, checking admin...");
  
  try {
    const configData = await (program.account as any).config.fetch(configPda);
    const currentAdmin = configData.admin.toBase58();
    
    if (currentAdmin === keypair.publicKey.toBase58()) {
      console.log("Admin already set correctly.");
      return;
    }

    console.log(`Current admin: ${currentAdmin}`);
    console.log(`Updating to:   ${keypair.publicKey.toBase58()}`);

    // Try update_admin with the current on-chain admin
    // First check if we have the old admin key at ~/.config/solana/id.json
    const oldAdminPath = path.resolve(process.env.HOME || "", ".config/solana/id.json");
    if (!fs.existsSync(oldAdminPath)) {
      console.error(`Cannot update: old admin keypair not found at ${oldAdminPath}`);
      console.error(`Current on-chain admin is: ${currentAdmin}`);
      return;
    }

    const oldAdminKeypair = Keypair.fromSecretKey(
      new Uint8Array(JSON.parse(fs.readFileSync(oldAdminPath, "utf-8")))
    );

    if (oldAdminKeypair.publicKey.toBase58() !== currentAdmin) {
      console.error(`Cannot update: ~/.config/solana/id.json (${oldAdminKeypair.publicKey.toBase58()}) does not match on-chain admin (${currentAdmin})`);
      return;
    }

    // Use old admin to call update_admin
    const oldProvider = new AnchorProvider(
      connection,
      new Wallet(oldAdminKeypair),
      { commitment: "confirmed" }
    );
    const oldProgram = new Program(idl as any, oldProvider);

    const txId = await (oldProgram.methods as any)
      .updateAdmin(keypair.publicKey)
      .accounts({
        admin: oldAdminKeypair.publicKey,
        config: configPda,
      })
      .rpc({ commitment: "confirmed" });

    console.log(`Admin updated! TX: ${txId}`);
    console.log(`New admin: ${keypair.publicKey.toBase58()}`);
  } catch (e: any) {
    console.error("Failed to update admin:", e.message);
    if (e.logs) console.error("Logs:", e.logs);
  }
}

main().catch(console.error);
