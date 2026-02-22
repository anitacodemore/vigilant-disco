/**
 * Update candyMachineConfig.json with Merkle roots and wallet addresses
 * 
 * Reads allowlistGroups.json and updates the config with current merkle roots
 * and payment destinations.
 * 
 * Usage: npx tsx scripts/updateguards/updateconfig.ts
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { WALLET } from '../../config/config.js';

async function updateConfigWithAllowlists() {
  // Read allowlist groups
  let allowlistGroups: any = {};
  try {
    const allowlistContent = readFileSync('config/allowlistGroups.json', 'utf-8');
    allowlistGroups = JSON.parse(allowlistContent);
  } catch (e) {
    console.error('ERROR: config/allowlistGroups.json not found. Run allowlist generate script first.');
    return;
  }

  // Read config
  const configContent = readFileSync('config/candyMachineConfig.json', 'utf-8');
  const config = JSON.parse(configContent);

  console.log('Updating candyMachineConfig.json...\n');

  // Update Merkle roots and destinations
  if (config.guards.groups) {
    for (const group of config.guards.groups) {
      const label = group.label;
      console.log(`Updating group: ${label}`);

      // Update Merkle root if allowlist exists
      if (group.guards.allowList && allowlistGroups[label]) {
        group.guards.allowList.merkleRoot = allowlistGroups[label].merkleRoot;
        console.log(`   Merkle root updated: ${allowlistGroups[label].merkleRoot.substring(0, 16)}...`);
      }

      // Update destination if empty
      if (group.guards.solPayment && !group.guards.solPayment.destination) {
        group.guards.solPayment.destination = WALLET.publicKey.toString();
        console.log(`   Payment destination set: ${WALLET.publicKey.toString()}`);
      }
    }
  }

  // Update creators if needed
  if (config.creators && config.creators.length > 0) {
    const firstCreator = config.creators[0];
    if (!firstCreator.address) {
      config.creators[0].address = WALLET.publicKey.toString();
      console.log(`\nCreator address updated: ${WALLET.publicKey.toString()}`);
    }
  }

  // Write updated config
  writeFileSync('config/candyMachineConfig.json', JSON.stringify(config, null, 2));
  console.log(`\nConfig updated successfully!`);
  console.log(`Review config/candyMachineConfig.json and adjust dates/prices as needed.`);
}

updateConfigWithAllowlists().catch(console.error);
