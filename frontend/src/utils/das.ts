const HELIUS_RPC = "https://devnet.helius-rpc.com/?api-key=61cc8843-f691-419c-86a2-ca23d79b425b";

export async function getCollectionNfts(collectionMint: string) {
  try {
    const response = await fetch(HELIUS_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "query-collection-nfts",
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
  } catch (error) {
    console.error("Error fetching collection NFTs:", error);
    return [];
  }
}

export async function getUserNfts(walletAddress: string, collectionMint: string) {
  try {
    const response = await fetch(HELIUS_RPC, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "query-user-nfts",
        method: "searchAssets",
        params: {
          ownerAddress: walletAddress,
          grouping: ["collection", collectionMint],
          page: 1,
          limit: 1000,
        },
      }),
    });

    const data = await response.json();
    return data.result?.items || [];
  } catch (error) {
    console.error("Error fetching DAS API:", error);
    return [];
  }
}
