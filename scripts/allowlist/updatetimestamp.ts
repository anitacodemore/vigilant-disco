import { readFileSync, writeFileSync } from 'node:fs';
import { WALLET } from '../../config/config.js';

/**
 * Update candyMachineConfig.json with current timestamps and wallet addresses
 * Supports 4 groups: vip, wl, presale, public
 */
function updateConfigTimestamps() {
    const walletAddress = WALLET.publicKey.toString();
    
    // Read config
    const configContent = readFileSync('config/candyMachineConfig.json', 'utf-8');
    const config = JSON.parse(configContent);
    
    console.log('Updating config/candyMachineConfig.json...\n');
    console.log(`   Wallet Address: ${walletAddress}\n`);
    
    // Update creator address
    if (config.creators && config.creators.length > 0) {
        config.creators[0].address = walletAddress;
        console.log(`Creator address updated`);
    }
    
    // Calculate timestamps - all groups start now, end 5 hours later
    const now = new Date();
    
    // Start 1 minute ago to ensure minting is live immediately
    const startTime = new Date(now);
    startTime.setMinutes(startTime.getMinutes() - 1);
    
    // End 5 hours after start
    const endTime = new Date(startTime);
    endTime.setHours(endTime.getHours() + 5);
    
    // Helper to format date as ISO string
    const formatDate = (date: Date) => date.toISOString();
    
    // Update guard groups
    if (config.guards.groups) {
        for (const group of config.guards.groups) {
            const label = group.label;
            console.log(`Updating group: ${label}`);
            
            // Update start date
            if (group.guards.startDate) {
                group.guards.startDate.date = formatDate(startTime);
                console.log(`   Start: ${formatDate(startTime)}`);
            }
            
            // Update end date
            if (group.guards.endDate) {
                group.guards.endDate.date = formatDate(endTime);
                console.log(`   End:   ${formatDate(endTime)}`);
            } else {
                // Add endDate if it doesn't exist
                group.guards.endDate = { date: formatDate(endTime) };
                console.log(`   End:   ${formatDate(endTime)} (added)`);
            }
            
            // Update payment destination
            if (group.guards.solPayment) {
                group.guards.solPayment.destination = walletAddress;
                console.log(`   Payment destination: ${walletAddress}`);
            }
        }
    }
    
    // Write updated config
    writeFileSync('config/candyMachineConfig.json', JSON.stringify(config, null, 2));
    console.log(`\nSUCCESS: Config updated successfully!`);
    console.log(`\nTimestamps set for all groups:`);
    console.log(`   Start: ${formatDate(startTime)}`);
    console.log(`   End:   ${formatDate(endTime)}`);
    console.log(`\nGroups configured: ${config.guards.groups?.map((g: any) => g.label).join(', ')}`);
}

updateConfigTimestamps();

