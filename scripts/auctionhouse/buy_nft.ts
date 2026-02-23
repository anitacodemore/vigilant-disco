import * as anchor from "@coral-xyz/anchor";
import { Connection, Keypair, PublicKey, ComputeBudgetProgram } from "@solana/web3.js";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
// Hardcode the Metaplex token metadata program ID since the export is different in some versions
const METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load buyer keypair (using a different wallet for the buyer to test the flow)
// Make sure this wallet has devnet SOL to purchase the NFT!
const KEYPAIR_PATH = path.resolve(__dirname, "../../walletlist/buyer.json"); 
// Fallback to guideSecret if buyer.json doesn't exist
const actualKeypairPath = fs.existsSync(KEYPAIR_PATH) ? KEYPAIR_PATH : path.resolve(__dirname, "../../config/guideSecret.json");
const keypairFile = fs.readFileSync(actualKeypairPath, "utf8");
const buyerKeypair = Keypair.fromSecretKey(Buffer.from(JSON.parse(keypairFile)));

const PNFT_GATE_PROGRAM_ID = new PublicKey("DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8");
const AUCTIONHOUSE_PROGRAM_ID = new PublicKey("ARrGiFxi6EcsLsTBVXxw1D5evXcjyWf2Zy7BezvJE1ct");

const auctionHouseIdlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/auctionhouse.json");
const auctionHouseIdl = JSON.parse(fs.readFileSync(auctionHouseIdlPath, "utf8"));

// MINT of the listed NFT to buy
const NFT_MINT = new PublicKey("CNADEH7ucKgZXA6CJEmDH81YfW65EhBSUu3cqew9qpSL");
// Seller (from mintedNfts.json: #5 owned by temp_receiver)
const SELLER_PUBKEY = new PublicKey("bF8CjfLX2y8VXRk8ejaCWFRhLycY22PXGoXZ1NvLC7p");

async function main() {
  const connection = new Connection("https://api.devnet.solana.com", "confirmed");
  console.log(`Using buyer wallet: ${buyerKeypair.publicKey.toBase58()}`);

  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(buyerKeypair), {
    preflightCommitment: "confirmed",
  });
  anchor.setProvider(provider);

  const auctionHouseProgram = new anchor.Program(auctionHouseIdl as anchor.Idl, provider) as any;

  console.log(`\n--- Buying NFT ${NFT_MINT.toBase58()} ---\n`);

  // PDAs
  const [marketplaceConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("marketplace_config")],
    AUCTIONHOUSE_PROGRAM_ID
  );

  const [listingPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("listing"), NFT_MINT.toBuffer()],
    AUCTIONHOUSE_PROGRAM_ID
  );

  // pNFT Gate PDAs
  const [pnftGateConfig] = PublicKey.findProgramAddressSync(
    [Buffer.from("config_v2")],
    PNFT_GATE_PROGRAM_ID
  );

  const [delegatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("delegate"), NFT_MINT.toBuffer()],
    PNFT_GATE_PROGRAM_ID
  );

  // Metaplex PDAs
  const [metadataPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer()],
    METADATA_PROGRAM_ID
  );

  const [masterEditionPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("edition")],
    METADATA_PROGRAM_ID
  );

  // Token Accounts
  const fromToken = await getAssociatedTokenAddress(NFT_MINT, SELLER_PUBKEY);
  const toToken = await getAssociatedTokenAddress(NFT_MINT, buyerKeypair.publicKey);

  // Token Records
  const [fromTokenRecord] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("token_record"), fromToken.toBuffer()],
    METADATA_PROGRAM_ID
  );

  const [toTokenRecord] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), NFT_MINT.toBuffer(), Buffer.from("token_record"), toToken.toBuffer()],
    METADATA_PROGRAM_ID
  );

  // Fetch Treasury from Config
  const configData = await auctionHouseProgram.account.marketplaceConfig.fetch(marketplaceConfig);
  const treasury = configData.treasury;

  try {
    console.log("Building transaction...");
    const txObj = await auctionHouseProgram.methods
      .buyNft()
      .accounts({
        marketplaceConfig: marketplaceConfig,
        listing: listingPda,
        buyer: buyerKeypair.publicKey,
        seller: SELLER_PUBKEY,
        treasury: treasury,
        mint: NFT_MINT,
        metadata: metadataPda,
        masterEdition: masterEditionPda,
        fromToken: fromToken,
        fromTokenRecord: fromTokenRecord,
        toToken: toToken,
        toTokenRecord: toTokenRecord,
        delegatePda: delegatePda,
        pnftGateConfig: pnftGateConfig,
        pnftGateProgram: PNFT_GATE_PROGRAM_ID,
        auctionHouseProgram: AUCTIONHOUSE_PROGRAM_ID,
        tokenMetadataProgram: METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        splAtaProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: anchor.web3.SystemProgram.programId,
        sysvarInstructions: anchor.web3.SYSVAR_INSTRUCTIONS_PUBKEY,
      })
      .transaction();

    console.log("Transaction built. Adding compute budget...");
    // Add compute budget instruction for the complex CPI chain (unlock -> transfer -> re-delegate -> lock)
    const computeIx = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });
    txObj.instructions.unshift(computeIx);

    txObj.feePayer = buyerKeypair.publicKey;
    txObj.recentBlockhash = (await connection.getLatestBlockhash()).blockhash;
    txObj.sign(buyerKeypair);

    const sig = await connection.sendRawTransaction(txObj.serialize(), { skipPreflight: true });
    console.log(`Sent! Confirming... sig: ${sig}`);
    await connection.confirmTransaction(sig, "confirmed");

    console.log(`Successfully bought NFT!`);
    console.log(`The NFT is now UNLOCKED in wallet: ${buyerKeypair.publicKey.toBase58()}`);
    console.log(`Buyer can freely transfer or list on any marketplace.`);
  } catch (e: any) {
    console.error("Failed to buy NFT.");
    if (e.logs) console.error("Logs:", e.logs);
    console.error(e);
  }
}

main().catch(console.error);
