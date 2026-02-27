import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
import { PNFT_GATE_PROGRAM_ID as PNFT_GATE_ID_STR, SOLANA_RPC } from "../../config/config.js";
const PNFT_GATE_PROGRAM_ID = new PublicKey(PNFT_GATE_ID_STR);

// Load owner keypair (wallet that owns the NFT)
const KEYPAIR_PATH = path.resolve(__dirname, "../../config/temp_receiver.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const ownerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

const pnftGateIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
const pnftGateIdl = JSON.parse(fs.readFileSync(pnftGateIdlPath, "utf8"));

// NFT #5 mint
const NFT_MINT = new PublicKey("CNADEH7ucKgZXA6CJEmDH81YfW65EhBSUu3cqew9qpSL");

async function main() {
  const connection = new Connection(SOLANA_RPC, "confirmed");
  console.log(`Owner wallet: ${ownerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(ownerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const pnftGateProgram = new anchor.Program(pnftGateIdl as anchor.Idl, provider) as any;

  console.log(`\n--- Opting in NFT ${NFT_MINT.toBase58()} ---\n`);

  // Token account (ATA)
  const tokenAccount = await getAssociatedTokenAddress(NFT_MINT, ownerKeypair.publicKey);

  // Metaplex PDAs
  const [metadataPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer()],
    METADATA_PROGRAM_ID
  );

  const [masterEditionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("edition")],
    METADATA_PROGRAM_ID
  );

  // Token Record PDA
  const [tokenRecord] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("token_record"), tokenAccount.toBuffer()],
    METADATA_PROGRAM_ID
  );

  // pnft_gate delegate PDA
  const [delegatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("delegate"), NFT_MINT.toBuffer()],
    PNFT_GATE_PROGRAM_ID
  );

  // Delegate Record PDA (Metaplex)
  const [delegateRecord] = PublicKey.findProgramAddressSync(
    [
      Buffer.from("metadata"),
      METADATA_PROGRAM_ID.toBuffer(),
      NFT_MINT.toBuffer(),
      Buffer.from("locked_transfer_delegate"),
      ownerKeypair.publicKey.toBuffer(),
      delegatePda.toBuffer(),
    ],
    METADATA_PROGRAM_ID
  );

  try {
    const tx = await pnftGateProgram.methods
      .optIn()
      .accounts({
        owner: ownerKeypair.publicKey,
        mint: NFT_MINT,
        token: tokenAccount,
        metadata: metadataPda,
        masterEdition: masterEditionPda,
        tokenRecord: tokenRecord,
        delegateRecord: delegateRecord,
        delegatePda: delegatePda,
        tokenMetadataProgram: METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        sysvarInstructions: anchor.web3.SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .rpc({ skipPreflight: true });

    console.log(`NFT opted in and locked!`);
    console.log(`TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e) {
    console.error("Failed to opt in.");
    console.error(e);
  }
}

main().catch(console.error);
