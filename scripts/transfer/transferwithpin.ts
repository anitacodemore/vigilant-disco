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
import * as crypto from "crypto";
import bs58 from "bs58";

// ESM compatibility
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

function getPinHash(pin: string): number[] {
  const hash = crypto.createHash("sha256").update(pin).digest();
  return Array.from(hash);
}

function loadKeypair(filePath: string): Keypair {
  const data = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  if (typeof data === "string") {
    return Keypair.fromSecretKey(bs58.decode(data));
  }
  return Keypair.fromSecretKey(new Uint8Array(data));
}

async function main() {
  const args = process.argv.slice(2);
  let mint = "";
  let pin = "";
  let keypairPath = "";
  let toAddress = "";

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      mint = args[i + 1] || "";
    }
    if (args[i] === "--pin" && args[i + 1]) {
      pin = args[i + 1] || "";
    }
    if (args[i] === "--keypair" && args[i + 1]) {
      keypairPath = args[i + 1] || "";
    }
    if (args[i] === "--to" && args[i + 1]) {
      toAddress = args[i + 1] || "";
    }
  }

  if (!mint || !pin || !keypairPath || !toAddress) {
    console.error("Usage: npx tsx scripts/transfer/transferwithpin.ts --mint <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR_PATH> --to <DESTINATION_PUBKEY>");
    process.exit(1);
  }

  const mintPubkey = new PublicKey(mint);
  const destinationPubkey = new PublicKey(toAddress);

  const resolvedKeypairPath = path.resolve(process.cwd(), keypairPath);
  if (!fs.existsSync(resolvedKeypairPath)) {
    console.error(`Keypair not found at ${resolvedKeypairPath}`);
    process.exit(1);
  }

  const ownerKeypair = loadKeypair(resolvedKeypairPath);

  const connection = new Connection(SOLANA_RPC, "confirmed");
  const wallet = new Wallet(ownerKeypair);
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });

  const idlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
  const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
  const program = new Program(idl as any, provider);

  console.log(`Transfer with PIN`);
  console.log(`Mint:        ${mint}`);
  console.log(`From:        ${ownerKeypair.publicKey.toBase58()}`);
  console.log(`To:          ${toAddress}`);
  console.log(`PIN:         ${pin}\n`);

  // --- Step 1: Unlock (OptOut with PIN) ---
  console.log("Step 1: Unlocking NFT with PIN...");

  const pinHashArray = getPinHash(pin);

  const [metadataPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer()],
    TOKEN_METADATA_PROGRAM_ID
  );

  const [masterEditionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("edition")],
    TOKEN_METADATA_PROGRAM_ID
  );

  const tokenAccount = getAssociatedTokenAddressSync(mintPubkey, ownerKeypair.publicKey);

  const [tokenRecordPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), tokenAccount.toBuffer()],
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

  const [pinHashPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pin"), ownerKeypair.publicKey.toBuffer(), mintPubkey.toBuffer()],
    PROGRAM_ID
  );

  const [configPda] = PublicKey.findProgramAddressSync([Buffer.from("config")], PROGRAM_ID);

  let unlockTx = "";

  try {
    unlockTx = await program.methods.optOut!(pinHashArray)
      .accounts({
        config: configPda,
        owner: ownerKeypair.publicKey,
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
      .signers([ownerKeypair])
      .rpc({ commitment: "confirmed" });

    console.log(`Unlocked! Signature: ${unlockTx}`);
  } catch (e: any) {
    console.error(`Failed to unlock:`, e.message);
    if (e.logs) console.error("Logs:", e.logs);
    process.exit(1);
  }

  // --- Step 2: Native Transfer via UMI ---
  console.log("\nStep 2: Transferring NFT natively...");

  // Wait for the unlock to fully finalize so RPC simulation sees it
  console.log("Waiting for unlock to finalize...");
  await connection.confirmTransaction(unlockTx, "finalized");
  console.log("Unlock finalized on-chain.");

  const { createUmi } = await import('@metaplex-foundation/umi-bundle-defaults');
  const { keypairIdentity, publicKey, createSignerFromKeypair } = await import('@metaplex-foundation/umi');
  const { transferV1, mplTokenMetadata } = await import('@metaplex-foundation/mpl-token-metadata');
  const { fromWeb3JsKeypair } = await import('@metaplex-foundation/umi-web3js-adapters');

  const umi = createUmi(RPC_URL).use(mplTokenMetadata());
  const umiKeypair = fromWeb3JsKeypair(ownerKeypair);
  umi.use(keypairIdentity(createSignerFromKeypair(umi, umiKeypair)));

  let transferSuccess = false;

  try {
    const tx = await transferV1(umi, {
      mint: publicKey(mintPubkey.toBase58()),
      authority: umi.identity,
      tokenOwner: publicKey(ownerKeypair.publicKey.toBase58()),
      destinationOwner: publicKey(destinationPubkey.toBase58()),
      tokenStandard: 4, // ProgrammableNonFungible
    }).sendAndConfirm(umi, { confirm: { commitment: "confirmed" } });

    transferSuccess = true;
    console.log(`Transfer successful! Signature: ${bs58.encode(tx.signature)}`);
    console.log(`\nThe new owner ${toAddress} can now call lockpnfts.ts to set their own PIN and lock the NFT.`);
  } catch (e: any) {
    console.error(`Transfer failed: ${e.message}`);
  }

  // --- Safety Net: Re-lock if transfer failed ---
  if (!transferSuccess) {
    console.log("\n[SAFETY] Transfer failed! Re-locking NFT to protect it...");
    
    try {
      // Re-derive the delegate record PDA (it was cleared by OptOut, need fresh one)
      const { Transaction, sendAndConfirmTransaction } = await import("@solana/web3.js");

      const tx = new Transaction();

      // 1) Re-delegate + Lock (OptIn)
      const optInIx = await program.methods.optIn!()
        .accounts({
          owner: ownerKeypair.publicKey,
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

      // 2) Re-set the same PIN
      const setPinIx = await program.methods.setPin!(pinHashArray)
        .accounts({
          owner: ownerKeypair.publicKey,
          mint: mintPubkey,
          pinHash: pinHashPda,
          systemProgram: SystemProgram.programId,
        })
        .instruction();

      tx.add(setPinIx);

      const relockSig = await sendAndConfirmTransaction(connection, tx, [ownerKeypair], {
        commitment: "confirmed"
      });

      console.log(`[SAFETY] NFT re-locked successfully! Signature: ${relockSig}`);
      console.log("[SAFETY] Your NFT is safe. The PIN has been preserved. Please try the transfer again.");
    } catch (relockErr: any) {
      console.error(`[SAFETY] CRITICAL: Failed to re-lock NFT! Manual re-lock required.`);
      console.error(`Run: npx tsx scripts/lock/lockpnfts.ts --mintaddress ${mint} --pin <YOUR_PIN> --keypair <YOUR_KEYPAIR>`);
      console.error("Error:", relockErr.message);
    }
  }
}

main().catch(console.error);

