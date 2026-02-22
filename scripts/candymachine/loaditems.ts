/**
 * Add config lines (NFT metadata) to candy machine from cache.json
 */

import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { keypairIdentity, publicKey } from "@metaplex-foundation/umi";
import {
  mplCandyMachine,
  fetchCandyMachine,
  addConfigLines,
} from "@metaplex-foundation/mpl-candy-machine";

import { QUICKNODE_RPC, WALLET, CANDY_MACHINE_ID } from "../../config/config.js";
import cache from "../../config/cache.json" with { type: "json" };

function walletToUmiKeypair(umi: any, keypair: any) {
  return umi.eddsa.createKeypairFromSecretKey(keypair.secretKey);
}

async function loadConfigLines() {
  if (!CANDY_MACHINE_ID) {
    console.error("ERROR: CANDY_MACHINE_ID is not set.");
    return;
  }

  console.log("Loading config lines into Candy Machine...\n");

  const umi = createUmi(QUICKNODE_RPC).use(mplCandyMachine());
  const umiKeypair = walletToUmiKeypair(umi, WALLET);
  umi.use(keypairIdentity(umiKeypair));

  const cmPk = publicKey(CANDY_MACHINE_ID);
  const candyMachine = await fetchCandyMachine(umi, cmPk);

  console.log(`   Candy Machine: ${candyMachine.publicKey}`);
  console.log(`   Items Available: ${candyMachine.data.itemsAvailable}`);
  console.log(`   Items Loaded: ${candyMachine.itemsLoaded}\n`);

  const itemCount = Number(candyMachine.data.itemsAvailable);

  // Build config lines from cache
  const configLines: { name: string; uri: string }[] = [];
  for (let i = 0; i < itemCount; i++) {
    const uri = cache.uploadedUris[`${i}.json` as keyof typeof cache.uploadedUris];
    if (!uri) {
      console.error(`ERROR: Missing URI for item ${i} (${i}.json) in cache.json`);
      return;
    }
    configLines.push({
      name: `#${i + 1}`,
      uri,
    });
  }

  console.log(`   Prepared ${configLines.length} config lines`);

  // Add in batches of 10 (transaction size limits)
  const BATCH_SIZE = 10;
  for (let i = 0; i < configLines.length; i += BATCH_SIZE) {
    const batch = configLines.slice(i, i + BATCH_SIZE);
    console.log(`   Adding items ${i} to ${i + batch.length - 1}...`);

    await addConfigLines(umi, {
      candyMachine: candyMachine.publicKey,
      index: i,
      configLines: batch,
    }).sendAndConfirm(umi);
  }

  // Verify with retry — wait for RPC to sync
  console.log(`\n   Verifying on-chain state (waiting for RPC sync)...`);
  const maxRetries = 10;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    await new Promise((r) => setTimeout(r, 3000));
    const updated = await fetchCandyMachine(umi, cmPk);
    const loaded = Number(updated.itemsLoaded);
    const available = Number(updated.data.itemsAvailable);
    
    if (loaded >= configLines.length) {
      console.log(`\nSUCCESS: Items Loaded: ${loaded} / ${available}`);
      return;
    }
    console.log(`   Attempt ${attempt}/${maxRetries}: ${loaded} / ${available} loaded...`);
  }

  // Final check
  const final = await fetchCandyMachine(umi, cmPk);
  console.log(`\nItems Loaded: ${final.itemsLoaded} / ${final.data.itemsAvailable}`);
  if (Number(final.itemsLoaded) < configLines.length) {
    console.warn(`WARNING: RPC may still be syncing. Items should appear shortly.`);
  }
}

loadConfigLines().catch(console.error);
