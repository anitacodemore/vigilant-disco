/**
 * Update Candy Machine Guard Groups on-chain
 * 
 * Reads candyMachineConfig.json and pushes the guard groups to the
 * on-chain candy machine. Supports allowlists, start/end dates,
 * SOL payment, and mint limits.
 * 
 * Usage: npx tsx scripts/updateguards/updateguards.ts [--group <LABEL>]
 * 
 * Options:
 *   --group <LABEL>   Only update a specific group (e.g. --group vip)
 *   --price <AMOUNT>  Override SOL price for the specified group
 *   --start <DATE>    Override start date (ISO format, e.g. "2026-03-01T00:00:00Z")
 *   --end <DATE>      Override end date (ISO format)
 *   --limit <NUMBER>  Override mint limit for the specified group
 */

import { PublicKey } from "@solana/web3.js";
import { toDateTime, sol } from "@metaplex-foundation/js";
import { METAPLEX, CANDY_MACHINE_ID } from '../../config/config.js';
import { readFileSync, writeFileSync } from 'node:fs';

async function updateCandyMachineGroups() {
  if (!CANDY_MACHINE_ID) {
    console.error('ERROR: CANDY_MACHINE_ID is not set in config/collectionconfig.json.');
    return;
  }

  // Parse CLI overrides
  const args = process.argv.slice(2);
  let targetGroup = "";
  let overridePrice: number | null = null;
  let overrideStart: string | null = null;
  let overrideEnd: string | null = null;
  let overrideLimit: number | null = null;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--group" && args[i + 1]) targetGroup = args[i + 1] || "";
    if (args[i] === "--price" && args[i + 1]) overridePrice = parseFloat(args[i + 1] || "0");
    if (args[i] === "--start" && args[i + 1]) overrideStart = args[i + 1] || null;
    if (args[i] === "--end" && args[i + 1]) overrideEnd = args[i + 1] || null;
    if (args[i] === "--limit" && args[i + 1]) overrideLimit = parseInt(args[i + 1] || "0");
  }

  // Read config
  const configContent = readFileSync('config/candyMachineConfig.json', 'utf-8');
  const config = JSON.parse(configContent);

  console.log(`Update Candy Machine Guards`);
  console.log(`Candy Machine: ${CANDY_MACHINE_ID}`);
  console.log(`Guard Groups:  ${config.guards.groups?.length || 0}\n`);

  const candyMachine = await METAPLEX
    .candyMachines()
    .findByAddress({ address: new PublicKey(CANDY_MACHINE_ID) });

  // Apply CLI overrides to config before building
  if (targetGroup && config.guards.groups) {
    let found = false;
    for (const group of config.guards.groups) {
      if (group.label === targetGroup) {
        found = true;
        if (overridePrice !== null && group.guards.solPayment) {
          console.log(`Override: ${targetGroup} price ${group.guards.solPayment.value} -> ${overridePrice} SOL`);
          group.guards.solPayment.value = overridePrice;
        }
        if (overrideStart && group.guards.startDate) {
          console.log(`Override: ${targetGroup} start -> ${overrideStart}`);
          group.guards.startDate.date = overrideStart;
        }
        if (overrideEnd && group.guards.endDate) {
          console.log(`Override: ${targetGroup} end -> ${overrideEnd}`);
          group.guards.endDate.date = overrideEnd;
        }
        if (overrideLimit !== null && group.guards.mintLimit) {
          console.log(`Override: ${targetGroup} limit ${group.guards.mintLimit.limit} -> ${overrideLimit}`);
          group.guards.mintLimit.limit = overrideLimit;
        }
      }
    }
    if (!found) {
      console.error(`Group "${targetGroup}" not found in config.`);
      return;
    }
    // Save overrides back to config file
    if (overridePrice !== null || overrideStart || overrideEnd || overrideLimit !== null) {
      writeFileSync('config/candyMachineConfig.json', JSON.stringify(config, null, 2));
      console.log("Overrides saved to candyMachineConfig.json\n");
    }
  }

  // Build guard groups from config
  const guardGroups: any[] = [];

  if (config.guards.groups) {
    for (const group of config.guards.groups) {
      const groupGuards: any = {};

      // Allowlist guard
      if (group.guards.allowList?.merkleRoot) {
        groupGuards.allowList = {
          merkleRoot: Buffer.from(group.guards.allowList.merkleRoot, 'hex')
        };
      }

      // Start date guard
      if (group.guards.startDate?.date) {
        groupGuards.startDate = {
          date: toDateTime(group.guards.startDate.date)
        };
      }

      // End date guard
      if (group.guards.endDate?.date) {
        groupGuards.endDate = {
          date: toDateTime(group.guards.endDate.date)
        };
      }

      // SOL payment guard
      if (group.guards.solPayment) {
        const destination = group.guards.solPayment.destination
          ? new PublicKey(group.guards.solPayment.destination)
          : METAPLEX.identity().publicKey;

        groupGuards.solPayment = {
          amount: sol(group.guards.solPayment.value),
          destination: destination
        };
      }

      // Mint limit guard
      if (group.guards.mintLimit) {
        groupGuards.mintLimit = {
          id: group.guards.mintLimit.id,
          limit: group.guards.mintLimit.limit
        };
      }

      guardGroups.push({
        label: group.label,
        guards: groupGuards
      });

      console.log(`  ${group.label}: price=${group.guards.solPayment?.value || "N/A"} SOL, limit=${group.guards.mintLimit?.limit || "N/A"}, start=${group.guards.startDate?.date || "N/A"}`);
    }
  }

  console.log("\nPushing guard groups on-chain...");

  // Build default guards
  const defaultGuards: any = {};

  const { response } = await METAPLEX.candyMachines().update({
    candyMachine,
    guards: defaultGuards,
    groups: guardGroups.map(g => ({
      label: g.label,
      guards: g.guards
    }))
  });

  console.log(`\nGuards updated on-chain!`);
  console.log(`Transaction: https://explorer.solana.com/tx/${response.signature}?cluster=devnet`);
}

updateCandyMachineGroups().catch(console.error);
