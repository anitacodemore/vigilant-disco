import { 
  Connection, 
  Keypair, 
  PublicKey, 
  Transaction, 
  sendAndConfirmTransaction,
  SYSVAR_INSTRUCTIONS_PUBKEY,
  SystemProgram
} from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
const { Program, AnchorProvider, Wallet } = anchor;
type Idl = anchor.Idl;
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import * as crypto from "crypto";
import bs58 from "bs58";

// ESM compatibility
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

// Calculate SHA-256 hash of the PIN
function getPinHash(pin: string): number[] {
  const hash = crypto.createHash("sha256").update(pin).digest();
  return Array.from(hash);
}

async function main() {
  // --- Parse CLI Arguments ---
  const args = process.argv.slice(2);
  let pin = "";
  let specificMint = "";
  let customKeypairPath = "";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--pin" && args[i + 1]) {
      pin = args[i + 1] || "";
    }
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      specificMint = args[i + 1] || "";
    }
    if (args[i] === "--keypair" && args[i + 1]) {
      customKeypairPath = args[i + 1] || "";
    }
  }

  if (!pin) {
    console.warn("\n⚠️ WARNING: No --pin provided! Locking NFT without setting a PIN.");
    console.warn("Usage: npx tsx scripts/lock/lockpnfts.ts [--mintaddress <MINT>] --pin <YOUR_PIN_HERE>\n");
  }

  // --- Setup Network and Provider ---
  const connection = new Connection(SOLANA_RPC, "confirmed");
  
  // Load payer/owner keypair
  const keypairPath = customKeypairPath 
    ? path.resolve(process.cwd(), customKeypairPath) 
    : path.resolve(__dirname, "../../config/guideSecret.json");
    
  if (!fs.existsSync(keypairPath)) {
    console.error(`Keypair not found at ${keypairPath}`);
    process.exit(1);
  }
  
  let keypair: Keypair;
  const secretData = JSON.parse(fs.readFileSync(keypairPath, "utf-8"));
  
  if (typeof secretData === "string") {
    // bs58 string format
    keypair = Keypair.fromSecretKey(bs58.decode(secretData));
  } else {
    // Uint8Array format
    keypair = Keypair.fromSecretKey(new Uint8Array(secretData));
  }
  
  const wallet = new Wallet(keypair);
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });

  // --- Load IDL ---
  const idlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  // --- Determine NFTs to Process ---
  let nfts: any[] = [];
  
  if (specificMint) {
    nfts = [{ name: "Specific Token", mint: specificMint }];
    console.log(`Locking specific NFT: ${specificMint}`);
  } else {
    const nftsPath = path.resolve(__dirname, "../../config/mintedNfts.json");
    if (!fs.existsSync(nftsPath)) {
      console.error(`Minted NFTs list not found at ${nftsPath}`);
      process.exit(1);
    }
    
    nfts = JSON.parse(fs.readFileSync(nftsPath, "utf-8"));
    if (!nfts || nfts.length === 0) {
      console.log("No minted NFTs found to lock.");
      return;
    }
    console.log(`Loaded ${nfts.length} NFTs from config to process for locking.`);
  }

  if (pin) {
    console.log(`Using PIN: "${pin}" (Hash: ${getPinHash(pin).slice(0, 4).map(x => x.toString(16).padStart(2, '0')).join("")}...)\n`);
  }

  for (const nft of nfts) {
    console.log(`\nLocking NFT: ${nft.name} (${nft.mint})`);
    try {
      const mintPubkey = new PublicKey(nft.mint);
      
      // Derive PDAs
      const [metadataPda] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("metadata"),
          TOKEN_METADATA_PROGRAM_ID.toBuffer(),
          mintPubkey.toBuffer()
        ],
        TOKEN_METADATA_PROGRAM_ID
      );

      const [masterEditionPda] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("metadata"),
          TOKEN_METADATA_PROGRAM_ID.toBuffer(),
          mintPubkey.toBuffer(),
          Buffer.from("edition")
        ],
        TOKEN_METADATA_PROGRAM_ID
      );

      const tokenAccount = getAssociatedTokenAddressSync(mintPubkey, keypair.publicKey);

      const [tokenRecordPda] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("metadata"),
          TOKEN_METADATA_PROGRAM_ID.toBuffer(),
          mintPubkey.toBuffer(),
          Buffer.from("token_record"),
          tokenAccount.toBuffer()
        ],
        TOKEN_METADATA_PROGRAM_ID
      );

      const [delegatePda] = PublicKey.findProgramAddressSync(
        [Buffer.from("delegate"), mintPubkey.toBuffer()],
        PROGRAM_ID
      );

      const [delegateRecordPda] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("metadata"),
          TOKEN_METADATA_PROGRAM_ID.toBuffer(),
          mintPubkey.toBuffer(),
          Buffer.from("delegate_record"),
          tokenAccount.toBuffer(),
          delegatePda.toBuffer()
        ],
        TOKEN_METADATA_PROGRAM_ID
      );

      // PIN Hash Account PDA
      const [pinHashPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("pin"), keypair.publicKey.toBuffer(), mintPubkey.toBuffer()],
        PROGRAM_ID
      );

      // Create a Transaction that batches both instructions if PIN is provided
      const tx = new Transaction();

      // 1) OptIn (Delegate and Lock)
      console.log("  -> Adding OptIn instruction...");
      const optInIx = await program.methods.optIn!()
        .accounts({
          owner: keypair.publicKey,
          mint: mintPubkey,
          token: tokenAccount,
          metadata: metadataPda,
          masterEdition: masterEditionPda,
          tokenRecord: tokenRecordPda,
          delegateRecord: delegateRecordPda,
          delegatePda: delegatePda,
          tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
          splTokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
          sysvarInstructions: SYSVAR_INSTRUCTIONS_PUBKEY,
        })
        .instruction();
      
      tx.add(optInIx);

      // 2) Set PIN (If provided)
      if (pin) {
        console.log("  -> Adding SetPin instruction...");
        const pinHashArray = getPinHash(pin);
        
        const setPinIx = await program.methods.setPin!(pinHashArray)
          .accounts({
            owner: keypair.publicKey,
            mint: mintPubkey,
            pinHash: pinHashPda,
            systemProgram: SystemProgram.programId,
          })
          .instruction();
          
        tx.add(setPinIx);
      }

      // Send the combined transaction
      console.log("  -> Sending transaction...");
      const txSignature = await sendAndConfirmTransaction(connection, tx, [keypair], {
        commitment: "confirmed"
      });

      console.log(`✅ Locked successfully! Signature: ${txSignature}`);
      console.log(`✅ Explorer: https://explorer.solana.com/tx/${txSignature}?cluster=devnet`);

    } catch (e: any) {
      console.error(`❌ Failed to lock NFT ${nft.mint}:`, e.message);
      if (e.logs) {
        console.error("Logs:", e.logs);
      }
    }
  }

  console.log("\nFinished processing all NFTs.");
}

main().catch(console.error);
