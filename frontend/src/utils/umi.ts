import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { mplTokenMetadata } from "@metaplex-foundation/mpl-token-metadata";
import { mplCandyMachine } from "@metaplex-foundation/mpl-candy-machine";
import { walletAdapterIdentity } from "@metaplex-foundation/umi-signer-wallet-adapters";

export const getUmi = () => {
  const rpcUrl = process.env.NEXT_PUBLIC_RPC_ENDPOINT || "https://api.devnet.solana.com";
  const umi = createUmi(rpcUrl)
    .use(mplTokenMetadata())
    .use(mplCandyMachine());
  
  return umi;
};
