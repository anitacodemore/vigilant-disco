import { SOLANA_RPC } from "../../config/config.js";
import { Keypair, PublicKey } from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";
import { fileURLToPath } from "url";
import { dirname } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
import bs58 from "bs58";
import { createUmi } from '@metaplex-foundation/umi-bundle-defaults';
import { keypairIdentity, publicKey, createSignerFromKeypair } from '@metaplex-foundation/umi';
import { transferV1, mplTokenMetadata } from '@metaplex-foundation/mpl-token-metadata';
import { fromWeb3JsKeypair } from '@metaplex-foundation/umi-web3js-adapters';

async function main() {
  const nftMint = new PublicKey("4AcJSuLHWkB6mQUkxgebhm8DE1fpHbXnj9EZ5BB4hpqS"); 
  
  const fromKeyPath = path.resolve(__dirname, "../../config/temp_receiver.json");
  const fromKeyStr = JSON.parse(fs.readFileSync(fromKeyPath, "utf-8"));
  const fromKeypair = Keypair.fromSecretKey(new Uint8Array(fromKeyStr));

  const toKeyPath = path.resolve(__dirname, "../../wallets/test-wallet-2.json");
  const toKeyStr = JSON.parse(fs.readFileSync(toKeyPath, "utf-8"));
  const toKeypair = Keypair.fromSecretKey(bs58.decode(toKeyStr));

  console.log(`Transferring NFT to ${toKeypair.publicKey.toBase58()}...`);
  
  const umi = createUmi(SOLANA_RPC).use(mplTokenMetadata());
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

    console.log(` TRANSFER SUCCESSFUL! Signature: ${bs58.encode(tx.signature)}`);
  } catch (e: any) {
    console.error(` ERROR:`, e.message);
  }
}

main();
