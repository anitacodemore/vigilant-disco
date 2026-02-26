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

const PROGRAM_ID = new PublicKey("DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8");
const RPC_URL = "https://api.devnet.solana.com";

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  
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

  console.log(`Initializing program config at: ${configPda.toBase58()}`);
  
  try {
    const txSignature = await program.methods.initialize!(keypair.publicKey)
      .accounts({
        config: configPda,
        admin: keypair.publicKey,
        systemProgram: SystemProgram.programId,
      })
      .signers([keypair])
      .rpc();

    console.log(`Initialized successfully! Signature: ${txSignature}`);
  } catch (e: any) {
    if (e.message.includes("already in use")) {
      console.log("Config already initialized!");
    } else {
      console.error("Failed:", e.message);
    }
  }
}

main().catch(console.error);
