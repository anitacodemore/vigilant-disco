import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
const { Program, AnchorProvider, Wallet } = anchor;
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../config/config.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);

// The OLD admin that's currently on-chain (from ~/.config/solana/id.json)
const OLD_ADMIN_PATH = path.resolve(process.env.HOME || "", ".config/solana/id.json");
// The NEW admin we want to set (guideSecret.json)
const NEW_ADMIN_PATH = path.resolve(__dirname, "../config/guideSecret.json");

async function main() {
  const connection = new Connection(SOLANA_RPC, "confirmed");

  // Load old admin keypair (must be the current on-chain admin)
  const oldAdminKeypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(OLD_ADMIN_PATH, "utf-8")))
  );

  // Load new admin public key
  const newAdminKeypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(NEW_ADMIN_PATH, "utf-8")))
  );

  console.log(`Current admin (old): ${oldAdminKeypair.publicKey.toBase58()}`);
  console.log(`New admin:           ${newAdminKeypair.publicKey.toBase58()}`);

  const wallet = new Wallet(oldAdminKeypair);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

  const idlPath = path.resolve(__dirname, "../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  const [configPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("config_v2")],
    PROGRAM_ID
  );

  console.log(`Config PDA: ${configPda.toBase58()}`);

  try {
    const txId = await (program.methods as any)
      .updateAdmin(newAdminKeypair.publicKey)
      .accounts({
        admin: oldAdminKeypair.publicKey,
        config: configPda,
      })
      .rpc({ commitment: "confirmed" });

    console.log(`Admin updated! TX: https://explorer.solana.com/tx/${txId}?cluster=devnet`);
    console.log(`New admin is now: ${newAdminKeypair.publicKey.toBase58()}`);
  } catch (e: any) {
    console.error("Failed to update admin:", e.message);
    if (e.logs) console.error("Logs:", e.logs);
  }
}

main().catch(console.error);
