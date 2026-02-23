import { createUmi } from "@metaplex-foundation/umi-bundle-defaults";
import { mplTokenMetadata } from "@metaplex-foundation/mpl-token-metadata";
import { mplCandyMachine } from "@metaplex-foundation/mpl-candy-machine";
import { walletAdapterIdentity } from "@metaplex-foundation/umi-signer-wallet-adapters";

export const getUmi = () => {
  const umi = createUmi("https://api.devnet.solana.com")
    .use(mplTokenMetadata())
    .use(mplCandyMachine());
  
  return umi;
};
