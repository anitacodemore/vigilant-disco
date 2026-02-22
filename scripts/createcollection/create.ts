import { METAPLEX, COLLECTION_METADATA_URI, WALLET, updateCollectionConfig } from '../../config/config.js';

async function createCollectionNft() {
    if (!COLLECTION_METADATA_URI) {
        console.error('ERROR: Collection metadata URI not found. Please run upload script first.');
        return;
    }
    const { nft: collectionNft } = await METAPLEX.nfts().create({
        name: "TEST PNFTS COLLECTION JENNY",
        uri: COLLECTION_METADATA_URI,
        sellerFeeBasisPoints: 0,
        isCollection: true,
        updateAuthority: WALLET,
      });
      const mintAddress = collectionNft.address.toString();
      console.log(`SUCCESS: Minted Collection NFT: ${mintAddress}`);
      console.log(`         https://explorer.solana.com/address/${mintAddress}?cluster=devnet`);

      // Auto-save to collectionconfig.json
      updateCollectionConfig('collectionNftMint', mintAddress);
}

createCollectionNft().catch(console.error);

