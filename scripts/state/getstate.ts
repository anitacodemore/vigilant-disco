import { SOLANA_RPC } from "../../config/config.js";
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { publicKey } from '@metaplex-foundation/umi';
import { fetchTokenRecord, findTokenRecordPda, TokenState } from '@metaplex-foundation/mpl-token-metadata';
import { PublicKey, Connection } from "@solana/web3.js";

async function main() {
  const args = process.argv.slice(2);
  let mint = "";
  
  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--mint" || args[i] === "--mintaddress") && args[i + 1]) {
      mint = args[i + 1] || "";
    }
  }

  if (!mint) {
    console.error("Usage: npx tsx scripts/state/getstate.ts --mint <MINT_ADDRESS>");
    process.exit(1);
  }

  const connection = new Connection(SOLANA_RPC, "confirmed");
  let mintPubkey: PublicKey;

  try {
    mintPubkey = new PublicKey(mint);
  } catch (e) {
    console.error("Invalid Mint Address provided.");
    process.exit(1);
  }

  console.log(`\nChecking state for Mint: ${mint}`);
  
  // Find active token account
  const largestAccounts = await connection.getTokenLargestAccounts(mintPubkey);
  const activeTokenAccountInfo = largestAccounts.value.find(acc => acc.uiAmount && acc.uiAmount > 0);
  
  if (!activeTokenAccountInfo) {
    console.error("Could not find an active token account with balance > 0 for this mint.");
    process.exit(1);
  }

  const tokenAccount = activeTokenAccountInfo.address;
  console.log(`Active Token Account: ${tokenAccount.toBase58()}`);

  // Fetch token owner
  const parsedAccount = await connection.getParsedAccountInfo(tokenAccount);
  const ownerStr = (parsedAccount.value?.data as any)?.parsed?.info?.owner;
  if(ownerStr) {
    console.log(`Current Owner: ${ownerStr}`);
  }

  const umi = createUmi(SOLANA_RPC);
  const tokenRecordPda = findTokenRecordPda(umi, {
    mint: publicKey(mint),
    token: publicKey(tokenAccount.toBase58())
  });

  console.log(`\nFetching Token Record...`);
  try {
    const tokenRecord = await fetchTokenRecord(umi, tokenRecordPda);
    
    // TokenState: 0 = Unlocked, 1 = Locked
    const stateStr = tokenRecord.state === TokenState.Unlocked ? "UNLOCKED" 
                   : tokenRecord.state === TokenState.Locked ? "LOCKED" 
                   : `Unknown (${tokenRecord.state})`;
    
    console.log(`Token Record State: ${stateStr}`);
    
    if (tokenRecord.delegate.__option === 'Some') {
      console.log(`Delegate: ${tokenRecord.delegate.value}`);
      console.log(`Delegate Role: ${tokenRecord.delegateRole.__option === 'Some' ? tokenRecord.delegateRole.value : "None"}`);
    } else {
      console.log(`Delegate: None`);
    }

  } catch (e: any) {
    if (e.name === "AccountNotFoundError" || (e.message && e.message.includes("AccountNotFoundError"))) {
      console.log("Token Record State: UNLOCKED (Token Record account has not been created yet or is empty)");
    } else {
      console.error("Error fetching Token Record:", e.message);
    }
  }
  console.log("\n");
}

main().catch(console.error);
