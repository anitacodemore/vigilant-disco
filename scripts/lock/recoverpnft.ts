import { 
  Connection, 
  Keypair, 
  PublicKey, 
  sendAndConfirmTransaction,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram
} from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
const { Program, AnchorProvider, Wallet } = anchor;
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

// ESM compatibility
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

async function main() {
  const args = process.argv.slice(2);
  let mint = "";
  let currentOwnerPubkeyStr = "";
  let destinationPubkeyStr = "";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--mint" && args[i + 1]) mint = args[i + 1] || "";
    if (args[i] === "--from" && args[i + 1]) currentOwnerPubkeyStr = args[i + 1] || "";
    if (args[i] === "--to" && args[i + 1]) destinationPubkeyStr = args[i + 1] || "";
  }

  if (!mint || !currentOwnerPubkeyStr || !destinationPubkeyStr) {
    console.error("Missing arguments! Usage:");
    console.error("npx tsx scripts/lock/recoverpnft.ts --mint <MINT_ADDRESS> --from <CURRENT_OWNER_PUBKEY> --to <DESTINATION_PUBKEY>");
    process.exit(1);
  }

  const mintPubkey = new PublicKey(mint);
  const fromOwnerPubkey = new PublicKey(currentOwnerPubkeyStr);
  const toOwnerPubkey = new PublicKey(destinationPubkeyStr);

  const connection = new Connection(SOLANA_RPC, "confirmed");
  
  // Load admin keypair
  const keypairPath = path.resolve(__dirname, "../../config/guideSecret.json");
  if (!fs.existsSync(keypairPath)) {
    console.error(`Admin Keypair not found at ${keypairPath}`);
    process.exit(1);
  }
  
  const adminKeypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(keypairPath, "utf-8")))
  );
  
  const wallet = new Wallet(adminKeypair);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

  const idlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  console.log(`Recovering Locked NFT ${mint}`);
  console.log(`From: ${fromOwnerPubkey.toBase58()}`);
  console.log(`To:   ${toOwnerPubkey.toBase58()}\n`);

  try {
    const [metadataPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );

    const [masterEditionPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("edition")],
      TOKEN_METADATA_PROGRAM_ID
    );

    const fromTokenAccount = getAssociatedTokenAddressSync(mintPubkey, fromOwnerPubkey);
    const toTokenAccount = getAssociatedTokenAddressSync(mintPubkey, toOwnerPubkey, true);

    const [fromTokenRecordPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), fromTokenAccount.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );

    const [toTokenRecordPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), toTokenAccount.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );

    const [delegatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("delegate"), mintPubkey.toBuffer()],
      PROGRAM_ID
    );

    const [configPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("config")],
      PROGRAM_ID
    );

    console.log("  -> Sending AdminTransfer transaction...");
    
    // Admin Transfer (Bypasses PIN + Permits)
    const txSignature = await program.methods.adminTransfer!()
      .accounts({
        config: configPda,
        admin: adminKeypair.publicKey,
        fromOwner: fromOwnerPubkey,
        mint: mintPubkey,
        metadata: metadataPda,
        masterEdition: masterEditionPda,
        fromToken: fromTokenAccount,
        fromTokenRecord: fromTokenRecordPda,
        toOwner: toOwnerPubkey,
        toToken: toTokenAccount,
        toTokenRecord: toTokenRecordPda,
        delegatePda: delegatePda,
        tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        splAtaProgram: new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
        systemProgram: SystemProgram.programId,
        sysvarInstructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .signers([adminKeypair])
      .rpc({ commitment: "confirmed" });

    console.log(`✅ Recovered successfully! Signature: ${txSignature}`);
    console.log(`✅ Explorer: https://explorer.solana.com/tx/${txSignature}?cluster=devnet\n`);

  } catch (e: any) {
    console.error(`❌ Failed to recover NFT ${mint}:`, e.message);
    if (e.logs) {
      console.error("Logs:", e.logs);
    }
  }
}

main().catch(console.error);
