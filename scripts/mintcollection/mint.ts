/**
 * Umi-based pNFT minting using mintV2
 * This replaces the legacy @metaplex-foundation/js SDK minting
 * for proper pNFT (ProgrammableNonFungible) support
 * 
 * Usage: npx tsx scripts/mintcollection/mint.ts <group> [--wallet <path-to-wallet.json>]
 * The wallet JSON file should contain a base58-encoded private key string.
 */

import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { keypairIdentity, generateSigner, publicKey, transactionBuilder, some } from "@metaplex-foundation/umi";
import { 
  mplCandyMachine, 
  fetchCandyMachine, 
  fetchCandyGuard, 
  mintV2,
  route,
  getMerkleProof,
  getMerkleRoot 
} from "@metaplex-foundation/mpl-candy-machine";
import { setComputeUnitLimit } from "@metaplex-foundation/mpl-toolbox";
import { TokenStandard } from "@metaplex-foundation/mpl-token-metadata";
import { toWeb3JsKeypair } from "@metaplex-foundation/umi-web3js-adapters";
import { Keypair } from "@solana/web3.js";
import bs58 from "bs58";

import { QUICKNODE_RPC, WALLET, CANDY_MACHINE_ID } from "../../config/config.js";
import { readFileSync } from "node:fs";
import candyMachineConfig from "../../config/candyMachineConfig.json" with { type: "json" };

/**
 * Load wallet from --wallet CLI flag or fall back to default WALLET from config
 */
function loadMinterWallet(): Keypair {
  const walletIdx = process.argv.indexOf("--wallet");
  if (walletIdx !== -1 && process.argv[walletIdx + 1]) {
    const walletPath = process.argv[walletIdx + 1]!;
    const raw = readFileSync(walletPath, "utf-8").trim();
    const key = JSON.parse(raw); // base58 string in JSON
    console.log(`Loading wallet from: ${walletPath}`);
    return Keypair.fromSecretKey(bs58.decode(key));
  }
  return WALLET;
}

const MINTER_WALLET = loadMinterWallet();

/**
 * Convert web3.js Keypair to Umi keypair
 */
function walletToUmiKeypair(umi: any, keypair: any) {
  return umi.eddsa.createKeypairFromSecretKey(keypair.secretKey);
}

/**
 * Mint pNFT using Umi mintV2
 */
async function mintPnftWithGroup(groupLabel: string) {
  if (!CANDY_MACHINE_ID) {
    console.error("ERROR: CANDY_MACHINE_ID is not set.");
    return;
  }

  // Find the group in config
  const group = candyMachineConfig.guards.groups?.find((g) => g.label === groupLabel);
  if (!group) {
    console.error(`ERROR: Guard group "${groupLabel}" not found in config.`);
    console.log(
      `Available groups: ${candyMachineConfig.guards.groups?.map((g) => g.label).join(", ") || "none"}`
    );
    return;
  }

  console.log(`Minting pNFT with guard group: ${groupLabel}`);
  console.log(`   Minter Wallet: ${MINTER_WALLET.publicKey.toBase58()}`);
  console.log(`   Token Standard: ProgrammableNonFungible`);

  // 1) Setup Umi
  const umi = createUmi(QUICKNODE_RPC).use(mplCandyMachine());
  const umiKeypair = walletToUmiKeypair(umi, MINTER_WALLET);
  umi.use(keypairIdentity(umiKeypair));

  const cmPk = publicKey(CANDY_MACHINE_ID);
  const candyMachine = await fetchCandyMachine(umi, cmPk);

  // Candy guard lives at candyMachine.mintAuthority
  const candyGuard = await fetchCandyGuard(umi, candyMachine.mintAuthority);

  console.log(`   Candy Machine: ${candyMachine.publicKey}`);
  console.log(`   Items Available: ${candyMachine.data.itemsAvailable}`);
  console.log(`   Items Redeemed: ${candyMachine.itemsRedeemed}`);

  // 2) Load allowlist groups (needed for both proof and mintArgs)
  let allowlistGroups: any = {};
  try {
    const allowlistContent = readFileSync("config/allowlistGroups.json", "utf-8");
    allowlistGroups = JSON.parse(allowlistContent);
  } catch (e) {
    // Will be handled below if allowlist guard is present
  }

  const guardGroup = candyGuard.groups.find((g: any) => g.label === groupLabel);
  const hasAllowList = guardGroup?.guards?.allowList?.__option === "Some";

  if (hasAllowList) {
    console.log(`   Allowlist guard detected, creating proof...`);

    if (Object.keys(allowlistGroups).length === 0) {
      console.error(`ERROR: config/allowlistGroups.json not found. Please run generate allowlists script first.`);
      return;
    }

    const groupAllowlist = allowlistGroups[groupLabel];
    if (!groupAllowlist) {
      console.error(`ERROR: Allowlist data not found for group "${groupLabel}"`);
      return;
    }

    const minterAddress = MINTER_WALLET.publicKey.toString();
    if (!groupAllowlist.addresses.includes(minterAddress)) {
      console.error(`ERROR: Address ${minterAddress} is not in the allowlist for group "${groupLabel}"`);
      return;
    }

    // Generate merkle proof using Umi's getMerkleProof
    const merkleProof = getMerkleProof(groupAllowlist.addresses, minterAddress);
    const merkleRoot = getMerkleRoot(groupAllowlist.addresses);
    console.log(`   Merkle proof generated (${merkleProof.length} elements)`);

    // Route instruction: allowList, path: "proof"
    console.log(`   Calling route instruction to create proof PDA...`);
    try {
      await route(umi, {
        candyMachine: candyMachine.publicKey,
        candyGuard: candyGuard.publicKey,
        group: groupLabel,
        guard: "allowList",
        routeArgs: {
          path: "proof",
          merkleRoot: merkleRoot,
          merkleProof: merkleProof,
        },
      }).sendAndConfirm(umi);
      console.log(`   Proof PDA created`);
    } catch (error: any) {
      // If PDA already exists, that's fine
      if (error.message?.includes("already in use") || error.message?.includes("already exists")) {
        console.log(`   Proof PDA already exists, continuing...`);
      } else {
        throw error;
      }
    }
  }

  // 3) Build mintV2 (pNFT) transaction
  console.log(`   Building mintV2 transaction...`);
  const nftMint = generateSigner(umi);

  // Build mint args based on the guards in this group
  const mintArgs: any = {};
  
  // Add solPayment mint arg if present
  if (group.guards.solPayment) {
    const destination = group.guards.solPayment.destination 
      ? publicKey(group.guards.solPayment.destination)
      : umi.identity.publicKey;
    mintArgs.solPayment = some({ destination });
  }
  
  // Add mintLimit mint arg if present
  if (group.guards.mintLimit) {
    mintArgs.mintLimit = some({ id: group.guards.mintLimit.id });
  }

  // Add allowList mint arg if present
  if (hasAllowList) {
    mintArgs.allowList = some({ merkleRoot: getMerkleRoot(allowlistGroups[groupLabel]?.addresses || []) });
  }

  const tx = transactionBuilder()
    .add(setComputeUnitLimit(umi, { units: 800_000 }))
    .add(
      mintV2(umi, {
        candyMachine: candyMachine.publicKey,
        candyGuard: candyGuard.publicKey,
        nftMint,
        collectionMint: candyMachine.collectionMint,
        collectionUpdateAuthority: candyMachine.authority,
        group: groupLabel,
        tokenStandard: TokenStandard.ProgrammableNonFungible,
        mintArgs,
      })
    );

  console.log(`   Sending transaction...`);
  const result = await tx.sendAndConfirm(umi);

  console.log(`\nSUCCESS: Minted pNFT: ${nftMint.publicKey}`);
  console.log(`         https://explorer.solana.com/address/${nftMint.publicKey}?cluster=devnet`);
  console.log(`         Signature: ${Buffer.from(result.signature).toString("base64").slice(0, 32)}...`);
}

// Get group label from command line argument
const groupLabel = process.argv[2] === "--" ? process.argv[3] : process.argv[2];

if (!groupLabel) {
  console.error("ERROR: Please provide a guard group label (admin, wl, or public)");
  console.log("Usage: npm run pnft:mint-v2 -- <group-label>");
  console.log("Example: npm run pnft:mint-v2 -- admin");
  process.exit(1);
}

mintPnftWithGroup(groupLabel).catch(console.error);
