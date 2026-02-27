import { Connection, Keypair, PublicKey, SystemProgram } from "@solana/web3.js";
import * as anchor from "@coral-xyz/anchor";
const { Program, AnchorProvider, Wallet } = anchor;
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import bs58 from "bs58";

// ESM compatibility
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);
const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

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
  let name: string | null = null;
  let symbol: string | null = null;
  let uri: string | null = null;
  let keypairPathArg = "";

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      mint = args[i + 1] || "";
    }
    if (args[i] === "--name" && args[i + 1]) {
      name = args[i + 1] || null;
    }
    if (args[i] === "--symbol" && args[i + 1]) {
      symbol = args[i + 1] || null;
    }
    if (args[i] === "--uri" && args[i + 1]) {
      uri = args[i + 1] || null;
    }
    if (args[i] === "--keypair" && args[i + 1]) {
      keypairPathArg = args[i + 1] || "";
    }
  }

  if (!mint) {
    console.error("Usage: npx tsx scripts/metadata/updatemetadata.ts --mint <MINT> [--keypair <KEYPAIR>] [--name \"New Name\"] [--symbol \"SYM\"] [--uri \"https://...\"]");
    process.exit(1);
  }

  if (!name && !symbol && !uri) {
    console.error("Error: At least one of --name, --symbol, or --uri must be provided.");
    process.exit(1);
  }

  const mintPubkey = new PublicKey(mint);

  const keypairPath = keypairPathArg
    ? path.resolve(process.cwd(), keypairPathArg)
    : path.resolve(__dirname, "../../config/guideSecret.json");

  if (!fs.existsSync(keypairPath)) {
    console.error(`Keypair not found at ${keypairPath}`);
    process.exit(1);
  }

  const signerKeypair = loadKeypair(keypairPath);
  const connection = new Connection(SOLANA_RPC, "confirmed");

  // Fetch current metadata via UMI
  const { createUmi } = await import('@metaplex-foundation/umi-bundle-defaults');
  const { publicKey, keypairIdentity, createSignerFromKeypair } = await import('@metaplex-foundation/umi');
  const { fetchMetadataFromSeeds, mplTokenMetadata, updateV1 } = await import('@metaplex-foundation/mpl-token-metadata');
  const { fromWeb3JsKeypair } = await import('@metaplex-foundation/umi-web3js-adapters');

  const umi = createUmi(RPC_URL).use(mplTokenMetadata());
  const currentMetadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(mint) });

  // Check who the update authority is
  const [metadataDelegatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata_delegate"), mintPubkey.toBuffer()],
    PROGRAM_ID
  );

  const updateAuthority = currentMetadata.updateAuthority;
  const isDirectAuthority = updateAuthority === signerKeypair.publicKey.toBase58();
  const isDelegatedAuthority = updateAuthority === metadataDelegatePda.toBase58();

  console.log("Update Metadata");
  console.log(`Signer:           ${signerKeypair.publicKey.toBase58()}`);
  console.log(`Mint:             ${mint}`);
  console.log(`Update Authority: ${updateAuthority}`);
  console.log(`\nCurrent Name:     "${currentMetadata.name}"`);
  console.log(`Current Symbol:   "${currentMetadata.symbol}"`);
  console.log(`Current URI:      ${currentMetadata.uri}`);
  console.log(`\nRequested Changes:`);
  if (name) console.log(`  Name:   "${currentMetadata.name}" -> "${name}"`);
  if (symbol) console.log(`  Symbol: "${currentMetadata.symbol}" -> "${symbol}"`);
  if (uri) console.log(`  URI:    "${currentMetadata.uri}" -> "${uri}"`);

  if (isDirectAuthority) {
    // --- Direct UMI update (signer IS the update authority) ---
    console.log(`\nMode: Direct Update (signer is the update authority)`);

    const umiKeypair = fromWeb3JsKeypair(signerKeypair);
    umi.use(keypairIdentity(createSignerFromKeypair(umi, umiKeypair)));

    try {
      const tx = await updateV1(umi, {
        mint: publicKey(mint),
        authority: umi.identity,
        data: {
          name: name || currentMetadata.name,
          symbol: symbol || currentMetadata.symbol,
          uri: uri || currentMetadata.uri,
          sellerFeeBasisPoints: currentMetadata.sellerFeeBasisPoints,
          creators: currentMetadata.creators,
        },
      }).sendAndConfirm(umi);

      console.log(`\nMetadata updated successfully! Signature: ${bs58.encode(tx.signature)}`);
    } catch (e: any) {
      console.error(`\nFailed to update metadata:`, e.message);
      if (e.logs) console.error("Logs:", e.logs);
    }

  } else if (isDelegatedAuthority) {
    // --- Delegated update (program PDA is the update authority) ---
    console.log(`\nMode: Delegated Update (program PDA is the update authority)`);

    const wallet = new Wallet(signerKeypair);
    const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
    const idlPath = path.resolve(__dirname, "../../pnft_gate/target/idl/pnft_gate.json");
    const idl = JSON.parse(fs.readFileSync(idlPath, "utf-8"));
    const program = new Program(idl as any, provider);

    const tokenAccount = getAssociatedTokenAddressSync(mintPubkey, signerKeypair.publicKey);
    const [metadataPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );

    try {
      // Build creators array from current metadata (unwrap UMI Option type)
      const rawCreators = currentMetadata.creators.__option === 'Some' 
        ? currentMetadata.creators.value 
        : [];
      const creatorsData = rawCreators.map((c: any) => ({
        address: new PublicKey(c.address),
        verified: c.verified,
        share: c.share,
      }));

      const newName = name || currentMetadata.name;
      const normalizedName = newName.toLowerCase().trim();
      const [nameRecordPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("name_record"), Buffer.from(normalizedName)],
        PROGRAM_ID
      );

      const txSignature = await program.methods.updateMetadataDelegated!(
        newName,
        symbol || currentMetadata.symbol,
        uri || currentMetadata.uri,
        creatorsData
      )
        .accounts({
          holder: signerKeypair.publicKey,
          mint: mintPubkey,
          tokenAccount: tokenAccount,
          metadata: metadataPda,
          metadataDelegatePda: metadataDelegatePda,
          nameRecord: nameRecordPda,
          tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
          systemProgram: SystemProgram.programId,
        })
        .signers([signerKeypair])
        .rpc({ commitment: "confirmed" });

      console.log(`\nMetadata updated successfully! Signature: ${txSignature}`);
      console.log(`Explorer: https://explorer.solana.com/tx/${txSignature}?cluster=devnet`);
    } catch (e: any) {
      console.error(`\nFailed to update metadata:`, e.message);
      if (e.logs) console.error("Logs:", e.logs);
    }

  } else {
    console.error(`\nError: Signer ${signerKeypair.publicKey.toBase58()} is not the update authority.`);
    console.error(`Update authority is: ${updateAuthority}`);
    console.error("Provide the correct --keypair for the update authority wallet.");
    process.exit(1);
  }

  // Wait for RPC propagation then verify
  console.log("\nWaiting for RPC to propagate...");
  await new Promise(resolve => setTimeout(resolve, 5000));
  const updated = await fetchMetadataFromSeeds(umi, { mint: publicKey(mint) });
  console.log(`\nVerified:`);
  console.log(`  Name:   "${updated.name}"`);
  console.log(`  Symbol: "${updated.symbol}"`);
  console.log(`  URI:    ${updated.uri}`);
}

main().catch(console.error);
