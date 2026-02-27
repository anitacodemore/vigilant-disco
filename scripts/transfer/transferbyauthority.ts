import { 
  Connection, 
  Keypair, 
  PublicKey, 
  SystemProgram,
  SYSVAR_INSTRUCTIONS_PUBKEY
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
const SPL_ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

async function main() {
  const args = process.argv.slice(2);
  let mint = "";
  let fromOwnerStr = "";
  let toOwnerStr = "";

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      mint = args[i + 1] || "";
    }
    if (args[i] === "--from" && args[i + 1]) {
      fromOwnerStr = args[i + 1] || "";
    }
    if (args[i] === "--to" && args[i + 1]) {
      toOwnerStr = args[i + 1] || "";
    }
  }

  if (!mint || !fromOwnerStr || !toOwnerStr) {
    console.error("Usage: npx tsx scripts/transfer/transferbyauthority.ts --mint <MINT> --from <CURRENT_OWNER_PUBKEY> --to <DESTINATION_PUBKEY>");
    console.error("\nNOTE: This script requires the NFT to be LOCKED (delegated) in the program.");
    console.error("If the NFT is not locked, use transferwithpin.ts instead.");
    process.exit(1);
  }

  const mintPubkey = new PublicKey(mint);
  const fromOwnerPubkey = new PublicKey(fromOwnerStr);
  const toOwnerPubkey = new PublicKey(toOwnerStr);

  const connection = new Connection(SOLANA_RPC, "confirmed");

  // Load admin keypair (collection authority)
  const adminKeypairPath = path.resolve(__dirname, "../../config/guideSecret.json");
  if (!fs.existsSync(adminKeypairPath)) {
    console.error(`Admin keypair not found at ${adminKeypairPath}`);
    process.exit(1);
  }

  const adminKeypair = Keypair.fromSecretKey(
    new Uint8Array(JSON.parse(fs.readFileSync(adminKeypairPath, "utf-8")))
  );

  const wallet = new Wallet(adminKeypair);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

  const idlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  console.log(`Transfer by Authority (Recovery)`);
  console.log(`Mint:        ${mint}`);
  console.log(`From:        ${fromOwnerStr}`);
  console.log(`To:          ${toOwnerStr}`);
  console.log(`Admin:       ${adminKeypair.publicKey.toBase58()}\n`);

  // Derive all PDAs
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

  try {
    console.log("Sending AdminTransfer transaction...");
    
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
        splAtaProgram: SPL_ATA_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        sysvarInstructions: SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .signers([adminKeypair])
      .rpc({ commitment: "confirmed" });

    console.log(`Recovery transfer successful! Signature: ${txSignature}`);
    console.log(`Explorer: https://explorer.solana.com/tx/${txSignature}?cluster=devnet`);
    console.log(`\nThe NFT is now UNLOCKED at ${toOwnerStr}. The new owner can set a new PIN and lock it.`);
  } catch (e: any) {
    console.error(`Failed to recover NFT:`, e.message);
    if (e.logs) console.error("Logs:", e.logs);
  }
}

main().catch(console.error);
