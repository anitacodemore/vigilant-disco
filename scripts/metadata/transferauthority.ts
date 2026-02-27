/**
 * Transfer Update Authority to Program's Metadata Delegate PDA
 * 
 * This transfers the update authority of an NFT from the current authority
 * to the program's metadata_delegate PDA, enabling holder-based metadata updates.
 * 
 * Usage: npx tsx scripts/metadata/transferauthority.ts --mint <MINT>
 */

import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

import { PNFT_GATE_PROGRAM_ID, SOLANA_RPC } from "../../config/config.js";
const PROGRAM_ID = new PublicKey(PNFT_GATE_PROGRAM_ID);

async function main() {
  const args = process.argv.slice(2);
  let mint = "";
  let keypairPathArg = "";

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      mint = args[i + 1] || "";
    }
    if (args[i] === "--keypair" && args[i + 1]) {
      keypairPathArg = args[i + 1] || "";
    }
  }

  if (!mint) {
    console.error("Usage: npx tsx scripts/metadata/transferauthority.ts --mint <MINT> [--keypair <CURRENT_AUTHORITY_KEYPAIR>]");
    process.exit(1);
  }

  const mintPubkey = new PublicKey(mint);

  // Derive the program's metadata delegate PDA
  const [metadataDelegatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata_delegate"), mintPubkey.toBuffer()],
    PROGRAM_ID
  );

  // Load current authority keypair
  const keypairPath = keypairPathArg
    ? path.resolve(process.cwd(), keypairPathArg)
    : path.resolve(__dirname, "../../config/guideSecret.json");

  if (!fs.existsSync(keypairPath)) {
    console.error(`Keypair not found at ${keypairPath}`);
    process.exit(1);
  }

  const data = JSON.parse(fs.readFileSync(keypairPath, "utf-8"));

  const { createUmi } = await import('@metaplex-foundation/umi-bundle-defaults');
  const { keypairIdentity, publicKey, createSignerFromKeypair } = await import('@metaplex-foundation/umi');
  const { fetchMetadataFromSeeds, mplTokenMetadata, updateV1 } = await import('@metaplex-foundation/mpl-token-metadata');
  const { fromWeb3JsKeypair } = await import('@metaplex-foundation/umi-web3js-adapters');
  const { Keypair } = await import('@solana/web3.js');

  let keypair: InstanceType<typeof Keypair>;
  if (typeof data === "string") {
    keypair = Keypair.fromSecretKey(bs58.decode(data));
  } else {
    keypair = Keypair.fromSecretKey(new Uint8Array(data));
  }

  const umi = createUmi(RPC_URL).use(mplTokenMetadata());
  const umiKeypair = fromWeb3JsKeypair(keypair);
  umi.use(keypairIdentity(createSignerFromKeypair(umi, umiKeypair)));

  // Fetch current metadata
  const currentMetadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(mint) });

  console.log("Transfer Update Authority to Program PDA");
  console.log(`Mint:                  ${mint}`);
  console.log(`Current Authority:     ${currentMetadata.updateAuthority}`);
  console.log(`New Authority (PDA):   ${metadataDelegatePda.toBase58()}`);

  if (currentMetadata.updateAuthority !== keypair.publicKey.toBase58()) {
    console.error(`\nError: Your keypair (${keypair.publicKey.toBase58()}) is not the current update authority.`);
    process.exit(1);
  }

  if (currentMetadata.updateAuthority === metadataDelegatePda.toBase58()) {
    console.log("\nUpdate authority is already set to the program PDA. Nothing to do.");
    return;
  }

  try {
    console.log("\nTransferring update authority...");
    const tx = await updateV1(umi, {
      mint: publicKey(mint),
      authority: umi.identity,
      newUpdateAuthority: publicKey(metadataDelegatePda.toBase58()),
      data: {
        name: currentMetadata.name,
        symbol: currentMetadata.symbol,
        uri: currentMetadata.uri,
        sellerFeeBasisPoints: currentMetadata.sellerFeeBasisPoints,
        creators: currentMetadata.creators,
      },
    }).sendAndConfirm(umi);

    console.log(`Authority transferred! Signature: ${bs58.encode(tx.signature)}`);
    console.log(`\nNFT holders can now update metadata using:`);
    console.log(`npx tsx scripts/metadata/updatemetadata.ts --mint ${mint} --keypair <HOLDER_KEYPAIR> --name "New Name"`);
  } catch (e: any) {
    console.error(`\nFailed:`, e.message);
    if (e.logs) console.error("Logs:", e.logs);
  }
}

main().catch(console.error);
