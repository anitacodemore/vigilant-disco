/**
 * Query NFTs from Candy Machine
 * 
 * Lists all minted NFTs with their index and mint address
 * Usage: npx tsx scripts/getpnfts/nftgetter.ts --candymachineid [id]
 */

import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { 
  mplCandyMachine,
  fetchCandyMachine,
} from "@metaplex-foundation/mpl-candy-machine";
import { 
  mplTokenMetadata,
} from "@metaplex-foundation/mpl-token-metadata";
import { 
  publicKey,
} from "@metaplex-foundation/umi";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

// ESM compatibility
const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// Config - Helius RPC with DAS support
const RPC_URL = "https://devnet.helius-rpc.com/?api-key=61cc8843-f691-419c-86a2-ca23d79b425b";

// Colors for console output
const colors = {
  reset: "\x1b[0m",
  green: "\x1b[32m",
  red: "\x1b[31m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  cyan: "\x1b[36m",
  magenta: "\x1b[35m",
};

function log(prefix: string, message: string, color = colors.reset) {
  console.log(`${color}${prefix} ${message}${colors.reset}`);
}

// Load candy machine ID from config
function loadCandyMachineId(): string {
  try {
    const configPath = path.join(__dirname, "../../config/candyMachineConfig.json");
    const config = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    return config.candyMachineId || "";
  } catch {
    return "";
  }
}

// Query NFTs using Helius DAS API directly
async function queryNftsByCollection(collectionMint: string): Promise<any[]> {
  const response = await fetch(RPC_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "query-nfts",
      method: "getAssetsByGroup",
      params: {
        groupKey: "collection",
        groupValue: collectionMint,
        page: 1,
        limit: 1000,
      },
    }),
  });
  
  const data = await response.json();
  return data.result?.items || [];
}

async function main() {
  const args = process.argv.slice(2);
  let candyMachineId = "";

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === "--candymachineid" || args[i] === "--candymachineId") && args[i + 1]) {
      candyMachineId = args[i + 1]!;
      break;
    }
  }

  if (!candyMachineId) {
    candyMachineId = args[0] || loadCandyMachineId() || "";
  }
  
  if (!candyMachineId || candyMachineId.startsWith("--")) {
    console.log("Usage: npx tsx scripts/getpnfts/nftgetter.ts --candymachineid <id>");
    console.log("   or: npx tsx scripts/getpnfts/nftgetter.ts <id>");
    console.log("\nOr set candyMachineId in config/candyMachineConfig.json");
    return;
  }
  
  console.log("\n" + "=".repeat(70));
  console.log("   Query NFTs from Candy Machine");
  console.log("=".repeat(70) + "\n");
  
  // Setup Umi
  const umi = createUmi(RPC_URL)
    .use(mplCandyMachine())
    .use(mplTokenMetadata());
  
  const candyMachinePk = publicKey(candyMachineId);
  
  log("[CANDY MACHINE]", candyMachineId, colors.blue);
  
  // Fetch Candy Machine data
  console.log("\n" + "-".repeat(70));
  console.log("STEP 1: Fetch Candy Machine Info");
  console.log("-".repeat(70));
  
  try {
    const candyMachine = await fetchCandyMachine(umi, candyMachinePk);
    
    const itemsAvailable = Number(candyMachine.data.itemsAvailable);
    const itemsRedeemed = Number(candyMachine.itemsRedeemed);
    const itemsRemaining = itemsAvailable - itemsRedeemed;
    
    log("[COLLECTION]", `${candyMachine.collectionMint}`, colors.cyan);
    log("[ITEMS AVAILABLE]", `${itemsAvailable}`, colors.blue);
    log("[ITEMS MINTED]", `${itemsRedeemed}`, colors.green);
    log("[ITEMS REMAINING]", `${itemsRemaining}`, colors.yellow);
    log("[AUTHORITY]", `${candyMachine.authority}`, colors.blue);
    
    // Query minted NFTs using Helius DAS API
    console.log("\n" + "-".repeat(70));
    console.log("STEP 2: Query Minted NFTs (via Helius DAS API)");
    console.log("-".repeat(70));
    
    if (itemsRedeemed === 0) {
      log("[INFO]", "No NFTs have been minted yet", colors.yellow);
    } else {
      const collectionMint = candyMachine.collectionMint.toString();
      
      log("[INFO]", `Querying NFTs from collection...`, colors.cyan);
      
      try {
        const assets = await queryNftsByCollection(collectionMint);
        
        // This is inside the big try block!
        if (assets.length > 0) {
          console.log("\n" + "-".repeat(70));
          console.log(`Found ${assets.length} NFTs:`);
          console.log("-".repeat(70));
          console.log(`${"#".padEnd(5)} | ${"NAME".padEnd(30)} | MINT ADDRESS`);
          console.log("-".repeat(70));
          
          const mintData: any[] = [];
          
          assets.forEach((asset: any, index: number) => {
            const id = (index + 1).toString().padEnd(5);
            const name = (asset.content?.metadata?.name || "Unknown").slice(0, 30).padEnd(30);
            const mint = asset.id;
            console.log(`${colors.cyan}${id}${colors.reset} | ${colors.green}${name}${colors.reset} | ${mint}`);
            
            mintData.push({
              id: index + 1,
              name: asset.content?.metadata?.name || "Unknown",
              mint: asset.id,
              uri: asset.content?.json_uri || "",
              owner: asset.ownership?.owner || "",
            });
          });
          
          console.log("-".repeat(70));
          log("[TOTAL]", `${assets.length} NFTs found`, colors.magenta);
          
          // Save to file for reference
          const outputPath = path.join(__dirname, "../../config/mintedNfts.json");
          fs.writeFileSync(outputPath, JSON.stringify(mintData, null, 2));
          log("[SAVED]", `Mint data saved to config/mintedNfts.json`, colors.green);
          
        } else {
          log("[INFO]", "No NFTs found in collection via DAS API", colors.yellow);
          log("[TIP]", "DAS API may take a few minutes to index new mints", colors.yellow);
        }
        
      } catch (dasError: any) {
        log("[WARNING]", `DAS API query failed: ${dasError.message}`, colors.yellow);
      }
    }
    
  } catch (e: any) {
    log("[ERROR]", `Failed to fetch Candy Machine: ${e.message}`, colors.red);
  }
  
  console.log("\n" + "=".repeat(70));
  console.log("   COMPLETE");
  console.log("=".repeat(70) + "\n");
}

main().catch(console.error);
