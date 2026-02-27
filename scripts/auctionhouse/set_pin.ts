import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createHash } from "crypto";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import { PNFT_GATE_PROGRAM_ID as PNFT_GATE_ID_STR, SOLANA_RPC } from "../../config/config.js";
const PNFT_GATE_PROGRAM_ID = new PublicKey(PNFT_GATE_ID_STR);

// Load owner keypair
const KEYPAIR_PATH = path.resolve(__dirname, "../../config/temp_receiver.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const ownerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

const pnftGateIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
const pnftGateIdl = JSON.parse(fs.readFileSync(pnftGateIdlPath, "utf8"));

// NFT mint to set PIN for
const NFT_MINT = new PublicKey("AY7nP3fTCKBeEFp8NVda2QNSn3VBd4ZFvuRw9txkixFF");

// The PIN (will be SHA-256 hashed before sending on-chain)
const PIN = "1234";

async function main() {
  const connection = new Connection(SOLANA_RPC, "confirmed");
  console.log(`Owner wallet: ${ownerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(ownerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const pnftGateProgram = new anchor.Program(pnftGateIdl as anchor.Idl, provider) as any;

  // SHA-256 hash the PIN
  const pinHash = createHash("sha256").update(PIN).digest();
  const pinHashArray = Array.from(pinHash);

  console.log(`\n--- Setting PIN for NFT ${NFT_MINT.toBase58()} ---`);
  console.log(`PIN: ${PIN}`);
  console.log(`PIN Hash: ${pinHash.toString("hex")}`);

  // PinHash PDA
  const [pinHashPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("pin"), ownerKeypair.publicKey.toBuffer(), NFT_MINT.toBuffer()],
    PNFT_GATE_PROGRAM_ID
  );

  try {
    const tx = await pnftGateProgram.methods
      .setPin(pinHashArray)
      .accounts({
        owner: ownerKeypair.publicKey,
        mint: NFT_MINT,
        pinHash: pinHashPda,
        systemProgram: anchor.web3.SystemProgram.programId,
      })
      .rpc();

    console.log(`\nPIN set successfully!`);
    console.log(`TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e) {
    console.error("Failed to set PIN.");
    console.error(e);
  }
}

main().catch(console.error);
