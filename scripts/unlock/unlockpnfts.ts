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
  let specificMint = "";
  let pin = "";
  let customKeypairPath = "";
  
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      specificMint = args[i + 1] || "";
    }
    if (args[i] === "--pin" && args[i + 1]) {
      pin = args[i + 1] || "";
    }
    if (args[i] === "--keypair" && args[i + 1]) {
      customKeypairPath = args[i + 1] || "";
    }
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

  const nftsToUnlock: { name: string, mint: string }[] = [];

  if (specificMint) {
    nftsToUnlock.push({ name: "Manual Override", mint: specificMint });
  } else {
    // Load minted NFTs
    const nftsPath = path.resolve(__dirname, "../../config/mintedNfts.json");
    if (fs.existsSync(nftsPath)) {
      const nfts = JSON.parse(fs.readFileSync(nftsPath, "utf-8"));
      nftsToUnlock.push(...nfts);
    }
  }

  if (nftsToUnlock.length === 0) {
    console.log("No NFTs found to unlock. Try passing --mint <mint_address>");
    return;
  }

  console.log(`Loaded ${nftsToUnlock.length} NFTs to process for unlocking.\n`);
  
  if (pin) {
    console.log(`Using PIN: "${pin}" (Hash: ${getPinHash(pin).slice(0, 4).map(x => x.toString(16).padStart(2, '0')).join("")}...)\n`);
  }

  for (const nft of nftsToUnlock) {
    console.log(`Unlocking NFT: ${nft.name} (${nft.mint})`);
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
        [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("delegate_record"), tokenAccount.toBuffer(), delegatePda.toBuffer()],
        TOKEN_METADATA_PROGRAM_ID
      );

      // PIN Hash Account PDA
      const [pinHashPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("pin"), keypair.publicKey.toBuffer(), mintPubkey.toBuffer()],
        PROGRAM_ID
      );

      // Load config PDA
      const [configPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("config")],
        PROGRAM_ID
      );

      console.log("  -> Sending OptOut transaction...");
      
      const pinHashArray = pin ? getPinHash(pin) : null;
      
      const txSignature = await program.methods.optOut!(pinHashArray)
        .accounts({
          config: configPda,
          owner: keypair.publicKey,
          pinHashAccount: pinHashPda,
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
        .signers([keypair])
        .rpc({ commitment: "confirmed" });

      console.log(` Unlocked successfully! Signature: ${txSignature}`);
      console.log(` Explorer: https://explorer.solana.com/tx/${txSignature}?cluster=devnet\n`);

    } catch (e: any) {
      console.error(` Failed to unlock NFT ${nft.mint}:`, e.message);
      if (e.logs) {
        console.error("Logs:", e.logs);
      }
      console.log("");
    }
  }

  console.log("Finished processing unlocking.");
}

main().catch(console.error);
