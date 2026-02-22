import {
    getMerkleProof,
    getMerkleRoot,
} from "@metaplex-foundation/mpl-candy-machine";
import { WALLET } from '../../config/config.js';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import candyMachineConfig from '../../config/candyMachineConfig.json' with { type: 'json' };

/**
 * Generate allowlists for all guard groups in the config
 * Reads addresses from config/groupAllowlists.json
 * This creates Merkle roots for each group that has an allowList guard
 */
async function generateAllowlistGroups() {
    console.log('Generating allowlists for guard groups...\n');
    
    // Read group allowlist addresses from config file
    let groupAddresses: Record<string, string[]> = {};
    const groupAllowlistPath = 'config/groupAllowlists.json';
    
    if (existsSync(groupAllowlistPath)) {
        const content = readFileSync(groupAllowlistPath, 'utf-8');
        groupAddresses = JSON.parse(content);
        console.log('Loaded addresses from config/groupAllowlists.json\n');
    } else {
        console.log('WARNING: config/groupAllowlists.json not found.');
        console.log('Using wallet address as fallback for all groups.\n');
    }
    
    // Read config
    const config = candyMachineConfig;
    const guardGroups = config.guards.groups || [];
    
    // For each group with allowList, generate Merkle root
    const allowlistGroups: Record<string, any> = {};
    
    for (const group of guardGroups) {
        if (group.guards?.allowList) {
            const label = group.label;
            console.log(`Processing group: ${label}`);
            
            // Get addresses for this group from config, or fall back to wallet
            let allowList: string[] = [];
            
            if (groupAddresses[label] && groupAddresses[label].length > 0) {
                allowList = [...groupAddresses[label]];
                // Ensure we have at least 2 addresses for valid Merkle tree
                if (allowList.length === 1) {
                    allowList.push(allowList[0]!); // Duplicate for single address
                }
            } else {
                // Fallback to wallet address
                allowList = [
                    WALLET.publicKey.toString(),
                    WALLET.publicKey.toString()
                ];
                console.log(`   (using wallet address as fallback)`);
            }
            
            console.log(`   Allowed addresses: ${allowList.length}`);
            allowList.forEach((addr, i) => {
                console.log(`   ${i + 1}. ${addr}`);
            });
            
            // Generate Merkle root
            const merkleRootBuffer = getMerkleRoot(allowList);
            const merkleRootHex = Buffer.from(merkleRootBuffer).toString('hex');
            
            console.log(`   Merkle Root: ${merkleRootHex}\n`);
            
            // Generate proofs for each unique address
            const proofs: Record<string, string[]> = {};
            const uniqueAddresses = [...new Set(allowList)];
            uniqueAddresses.forEach((addr) => {
                const proof = getMerkleProof(allowList, addr);
                proofs[addr] = proof.map(p => Buffer.from(p).toString('hex'));
            });
            
            allowlistGroups[label] = {
                merkleRoot: merkleRootHex,
                merkleRootBuffer: Array.from(merkleRootBuffer),
                addresses: allowList,
                proofs: proofs
            };
        }
    }
    
    // Save to file
    writeFileSync('config/allowlistGroups.json', JSON.stringify(allowlistGroups, null, 2));
    console.log(`Allowlist groups saved to config/allowlistGroups.json`);
    console.log(`\nRun 'npm run pnft:update-config' to apply Merkle roots to candy machine config`);
}

generateAllowlistGroups().catch(console.error);

