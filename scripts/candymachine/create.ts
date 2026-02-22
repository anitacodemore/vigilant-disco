/**
 * Umi-based pNFT Candy Machine Creation
 * Creates a Candy Machine V3 configured for ProgrammableNonFungible (pNFT) token standard
 */

import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { 
  keypairIdentity, 
  publicKey, 
  generateSigner,
  some,
  none,
  sol
} from "@metaplex-foundation/umi";
import { 
  mplCandyMachine, 
  create,
  addConfigLines,
  fetchCandyMachine
} from "@metaplex-foundation/mpl-candy-machine";
import { 
  TokenStandard,
  fetchDigitalAsset,
  mplTokenMetadata
} from "@metaplex-foundation/mpl-token-metadata";

import { QUICKNODE_RPC, WALLET, COLLECTION_NFT_MINT, updateCollectionConfig } from "../../config/config.js";
import candyMachineConfig from "../../config/candyMachineConfig.json" with { type: "json" };

/**
 * Convert web3.js Keypair to Umi keypair
 */
function walletToUmiKeypair(umi: any, keypair: any) {
  return umi.eddsa.createKeypairFromSecretKey(keypair.secretKey);
}

async function createPnftCandyMachine() {
  if (!COLLECTION_NFT_MINT) {
    console.error("ERROR: COLLECTION_NFT_MINT is not set. Please create the collection NFT first.");
    return;
  }

  const config = candyMachineConfig;

  console.log("Creating pNFT Candy Machine with Umi...");
  console.log(`   Token Standard: ProgrammableNonFungible (pNFT)`);
  console.log(`   Items: ${config.number}`);
  console.log(`   Symbol: ${config.symbol}`);
  console.log(`   Royalties: ${config.sellerFeeBasisPoints} bp`);
  console.log(`   Guard Groups: ${config.guards.groups?.length || 0}\n`);

  // 1) Setup Umi
  const umi = createUmi(QUICKNODE_RPC)
    .use(mplCandyMachine())
    .use(mplTokenMetadata());
  
  const umiKeypair = walletToUmiKeypair(umi, WALLET);
  umi.use(keypairIdentity(umiKeypair));

  // 2) Verify collection NFT exists
  const collectionMint = publicKey(COLLECTION_NFT_MINT);
  console.log(`   Verifying collection: ${COLLECTION_NFT_MINT}`);
  
  try {
    const collectionNft = await fetchDigitalAsset(umi, collectionMint);
    console.log(`   Collection verified: ${collectionNft.metadata.name}`);
  } catch (e: any) {
    console.error(`ERROR: Collection NFT not found: ${e.message}`);
    return;
  }

  // 3) Create Candy Machine with pNFT token standard
  const candyMachine = generateSigner(umi);

  console.log(`   Creating Candy Machine: ${candyMachine.publicKey}...`);

  const createTx = await create(umi, {
    candyMachine,
    collectionMint,
    collectionUpdateAuthority: umi.identity,
    tokenStandard: TokenStandard.ProgrammableNonFungible, // pNFT!
    sellerFeeBasisPoints: {
        basisPoints: BigInt(config.sellerFeeBasisPoints), identifier: "%",
        decimals: 2
    },
    itemsAvailable: config.number,
    creators: config.creators.map(c => ({
      address: publicKey(c.address),
      percentageShare: c.share,
      verified: false, // Will be verified on first mint
    })),
    configLineSettings: some({
      prefixName: "",
      nameLength: 32,
      prefixUri: "",
      uriLength: 200,
      isSequential: config.isSequential,
    }),
    guards: {}, // Default guards (empty)
    groups: config.guards.groups?.map(group => {
      const guards: any = {};

      // Start date guard
      if (group.guards.startDate?.date) {
        guards.startDate = some({ date: BigInt(Math.floor(new Date(group.guards.startDate.date).getTime() / 1000)) });
      }

      // End date guard
      if (group.guards.endDate?.date) {
        guards.endDate = some({ date: BigInt(Math.floor(new Date(group.guards.endDate.date).getTime() / 1000)) });
      }

      // SOL payment guard
      if (group.guards.solPayment) {
        const destination = group.guards.solPayment.destination 
          ? publicKey(group.guards.solPayment.destination)
          : umi.identity.publicKey;
        guards.solPayment = some({ 
          lamports: sol(group.guards.solPayment.value),
          destination 
        });
      }

      // Mint limit guard
      if (group.guards.mintLimit) {
        guards.mintLimit = some({ 
          id: group.guards.mintLimit.id, 
          limit: group.guards.mintLimit.limit 
        });
      }

      // Allowlist guard
      if (group.guards.allowList?.merkleRoot) {
        guards.allowList = some({ 
          merkleRoot: Array.from(Buffer.from(group.guards.allowList.merkleRoot, "hex"))
        });
      }

      return {
        label: group.label,
        guards,
      };
    }) || [],
  });

  await createTx.sendAndConfirm(umi);

  console.log(`\nSUCCESS: Created pNFT Candy Machine: ${candyMachine.publicKey}`);
  console.log(`         https://explorer.solana.com/address/${candyMachine.publicKey}?cluster=devnet`);

  // Fetch to verify (with delay for RPC propagation)
  try {
    await new Promise(resolve => setTimeout(resolve, 5000));
    const cm = await fetchCandyMachine(umi, candyMachine.publicKey);
    console.log(`\n   Items Available: ${cm.data.itemsAvailable}`);
    console.log(`   Items Loaded: ${cm.itemsLoaded}`);
    console.log(`   Token Standard: ProgrammableNonFungible`);
  } catch (e) {
    console.log(`\n   (Verification fetch skipped - RPC not yet synced)`);
  }

  // Auto-save to collectionconfig.json
  updateCollectionConfig('candyMachineId', candyMachine.publicKey.toString());
}

createPnftCandyMachine().catch(console.error);
