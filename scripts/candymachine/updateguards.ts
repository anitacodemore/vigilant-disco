/**
 * Update Candy Machine guards on-chain with current config
 * This pushes the local candyMachineConfig.json guards to the on-chain candy machine
 */

import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { keypairIdentity, publicKey, some, sol } from "@metaplex-foundation/umi";
import {
  mplCandyMachine,
  fetchCandyMachine,
  fetchCandyGuard,
  updateCandyGuard,
} from "@metaplex-foundation/mpl-candy-machine";

import { QUICKNODE_RPC, WALLET, CANDY_MACHINE_ID } from "../../config/config.js";
import candyMachineConfig from "../../config/candyMachineConfig.json" with { type: "json" };

function walletToUmiKeypair(umi: any, keypair: any) {
  return umi.eddsa.createKeypairFromSecretKey(keypair.secretKey);
}

async function updateGuards() {
  if (!CANDY_MACHINE_ID) {
    console.error("ERROR: CANDY_MACHINE_ID is not set.");
    return;
  }

  console.log("Updating Candy Machine guards on-chain...\n");

  const umi = createUmi(QUICKNODE_RPC).use(mplCandyMachine());
  const umiKeypair = walletToUmiKeypair(umi, WALLET);
  umi.use(keypairIdentity(umiKeypair));

  const cmPk = publicKey(CANDY_MACHINE_ID);
  const candyMachine = await fetchCandyMachine(umi, cmPk);
  const candyGuard = await fetchCandyGuard(umi, candyMachine.mintAuthority);

  console.log(`   Candy Machine: ${candyMachine.publicKey}`);
  console.log(`   Candy Guard: ${candyGuard.publicKey}\n`);

  const config = candyMachineConfig;

  // Build groups from config
  const groups = config.guards.groups?.map((group) => {
    const guards: any = {};

    if (group.guards.startDate?.date) {
      guards.startDate = some({
        date: BigInt(Math.floor(new Date(group.guards.startDate.date).getTime() / 1000)),
      });
    }

    if (group.guards.endDate?.date) {
      guards.endDate = some({
        date: BigInt(Math.floor(new Date(group.guards.endDate.date).getTime() / 1000)),
      });
    }

    if (group.guards.solPayment) {
      const destination = group.guards.solPayment.destination
        ? publicKey(group.guards.solPayment.destination)
        : umi.identity.publicKey;
      guards.solPayment = some({
        lamports: sol(group.guards.solPayment.value),
        destination,
      });
    }

    if (group.guards.mintLimit) {
      guards.mintLimit = some({
        id: group.guards.mintLimit.id,
        limit: group.guards.mintLimit.limit,
      });
    }

    if (group.guards.allowList?.merkleRoot) {
      guards.allowList = some({
        merkleRoot: Array.from(Buffer.from(group.guards.allowList.merkleRoot, "hex")),
      });
    }

    console.log(`   Group "${group.label}" configured`);
    if (group.guards.allowList?.merkleRoot) {
      console.log(`      Merkle Root: ${group.guards.allowList.merkleRoot}`);
    }

    return { label: group.label, guards };
  }) || [];

  console.log(`\n   Updating ${groups.length} guard groups on-chain...`);

  await updateCandyGuard(umi, {
    candyGuard: candyGuard.publicKey,
    guards: {}, // default guards (empty)
    groups,
  }).sendAndConfirm(umi);

  console.log(`\nSUCCESS: Guards updated on-chain!`);
}

updateGuards().catch(console.error);
