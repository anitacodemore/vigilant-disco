import { Keypair, PublicKey } from "@solana/web3.js";
import * as fs from "fs";
import bs58 from "bs58";
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { keypairIdentity, publicKey, createSignerFromKeypair } from '@metaplex-foundation/umi';
import { transferV1, mplTokenMetadata } from '@metaplex-foundation/mpl-token-metadata';
import { fromWeb3JsKeypair } from '@metaplex-foundation/umi-web3js-adapters';

async function main() {
  const nftMint = new PublicKey("4AcJSuLHWkB6mQUkxgebhm8DE1fpHbXnj9EZ5BB4hpqS"); 
  
  const fromKeyStr = JSON.parse(fs.readFileSync("/Users/rilso/Desktop/candy-backend/config/temp_receiver.json", "utf-8"));
  const fromKeypair = Keypair.fromSecretKey(new Uint8Array(fromKeyStr));

  const toKeyStr = JSON.parse(fs.readFileSync("/Users/rilso/Desktop/candy-backend/walletlist/newwallet2.json", "utf-8"));
  const toKeypair = Keypair.fromSecretKey(bs58.decode(toKeyStr));

  console.log(`Transferring NFT to ${toKeypair.publicKey.toBase58()}...`);
  
  const umi = createUmi("https://api.devnet.solana.com").use(mplTokenMetadata());
  const umiKeypair = fromWeb3JsKeypair(fromKeypair);
  umi.use(keypairIdentity(createSignerFromKeypair(umi, umiKeypair)));

  try {
    const tx = await transferV1(umi, {
      mint: publicKey(nftMint.toBase58()),
      authority: umi.identity,
      tokenOwner: publicKey(fromKeypair.publicKey.toBase58()),
      destinationOwner: publicKey(toKeypair.publicKey.toBase58()),
      tokenStandard: 4, // ProgrammableNonFungible
    }).sendAndConfirm(umi);

    console.log(`✅ TRANSFER SUCCESSFUL! Signature: ${bs58.encode(tx.signature)}`);
  } catch (e: any) {
    console.error(`❌ ERROR:`, e.message);
  }
}

main();
