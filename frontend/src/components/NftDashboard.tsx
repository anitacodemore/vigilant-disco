"use client";

import { useState, useEffect } from "react";
import { NftCard } from "@/components/NftCard";
import { getUserNfts } from "@/utils/das";
import { useWallet } from "@solana/wallet-adapter-react";

const COLLECTION_MINT = process.env.NEXT_PUBLIC_COLLECTION_MINT || "";

export function NftDashboard() {
  const { publicKey } = useWallet();
  const [nfts, setNfts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchNfts = async () => {
    if (!publicKey) return;
    setLoading(true);
    try {
      const assets = await getUserNfts(publicKey.toBase58(), COLLECTION_MINT);
      setNfts(assets);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchNfts();
  }, [publicKey]);

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-12">
        <svg className="animate-spin h-8 w-8 text-brand-500 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className="text-white/50 animate-pulse">Scanning wallet for Terminal passes...</p>
      </div>
    );
  }

  if (nfts.length === 0) {
    return (
      <div className="glass-panel p-8 rounded-2xl text-center">
        <h3 className="text-xl font-bold text-white mb-2">No passes found</h3>
        <p className="text-white/60">You don't hold any NFTs from this collection. Go mint one!</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
      {nfts.map((nft) => (
        <NftCard key={nft.id} nft={nft} onActionComplete={fetchNfts} />
      ))}
    </div>
  );
}
