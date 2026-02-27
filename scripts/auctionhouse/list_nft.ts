import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import BN from "bn.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

// Load seller keypair (must be a wallet that owns an UNLOCKED pNFT)
const KEYPAIR_PATH = path.resolve(__dirname, "../../config/temp_receiver.json");
const keypairFile = fs.readFileSync(KEYPAIR_PATH, "utf8");
const sellerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

import { AUCTIONHOUSE_PROGRAM_ID as AH_ID_STR, SOLANA_RPC as AH_RPC } from "../../config/config.js";
const AUCTIONHOUSE_PROGRAM_ID = new PublicKey(AH_ID_STR);
const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

// NFT #10 owned by temp_receiver
const NFT_MINT = new PublicKey("AY7nP3fTCKBeEFp8NVda2QNSn3VBd4ZFvuRw9txkixFF");
const LIST_PRICE_SOL = 0.5;

async function main() {
  const connection = new Connection(AH_RPC, "confirmed");
  console.log(`Using seller wallet: ${sellerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(sellerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log(`\n--- Listing NFT ${NFT_MINT.toBase58()} ---\n`);

  const priceLamports = new BN(LIST_PRICE_SOL * anchor.web3.LAMPORTS_PER_SOL);

  // Seller's ATA
  const sellerToken = await getAssociatedTokenAddress(NFT_MINT, sellerKeypair.publicKey);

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
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("token_record"), sellerToken.toBuffer()],
    METADATA_PROGRAM_ID
  );

  // Listing PDA
  const [listingPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("listing"), NFT_MINT.toBuffer()],
    AUCTIONHOUSE_PROGRAM_ID
  );

  // Marketplace config PDA
  const [marketplaceConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("marketplace_config")],
    AUCTIONHOUSE_PROGRAM_ID
  );

  try {
    const tx = await auctionHouseProgram.methods
      .listNft(priceLamports)
      .accounts({
        seller: sellerKeypair.publicKey,
        mint: NFT_MINT,
        sellerToken: sellerToken,
        metadata: metadataPda,
        masterEdition: masterEditionPda,
        tokenRecord: tokenRecord,
        listing: listingPda,
        marketplaceConfig: marketplaceConfig,
        tokenMetadataProgram: METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        sysvarInstructions: anchor.web3.SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .rpc();

    console.log(`Successfully listed NFT for ${LIST_PRICE_SOL} SOL!`);
    console.log(`Listing PDA: ${listingPda.toBase58()}`);
    console.log(`TX: https://explorer.solana.com/tx/${tx}?cluster=devnet`);
  } catch (e) {
    console.error("Failed to list NFT.");
    console.error(e);
  }
}

main().catch(console.error);
