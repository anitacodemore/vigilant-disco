"use client";

import { useEffect, useState } from "react";
import { fetchAllListings, Listing } from "@/lib/fetchers";
import NftCard from "@/components/NftCard";
import { RefreshCw, ShoppingBag } from "lucide-react";

export default function HomePage() {
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(true);

  const loadListings = async () => {
    setLoading(true);
    try {
      const data = await fetchAllListings();
      setListings(data);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadListings();
  }, []);

  return (
    <div className="animate-fade-in">
      {/* Hero */}
      <div className="text-center mb-12">
        <h1 className="text-4xl md:text-5xl font-extrabold bg-gradient-to-r from-white via-violet-200 to-fuchsia-300 bg-clip-text text-transparent">
          NFT Marketplace
        </h1>
        <p className="text-white/40 mt-3 max-w-md mx-auto">
          Browse, buy, and sell pNFTs on Solana. Protected by PIN-based locking.
        </p>
      </div>

      {/* Actions bar */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-2">
          <ShoppingBag className="w-5 h-5 text-violet-400" />
          <span className="text-sm text-white/60">
            {loading ? "Loading..." : `${listings.length} listing${listings.length !== 1 ? "s" : ""}`}
          </span>
        </div>
        <button
          onClick={loadListings}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.04] border border-white/[0.06] text-sm text-white/60 hover:text-white hover:border-violet-500/30 transition-all disabled:opacity-40"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="rounded-2xl overflow-hidden border border-white/[0.06] bg-[#0e0e14]">
              <div className="aspect-square skeleton" />
              <div className="p-4 space-y-2">
                <div className="skeleton h-4 w-2/3" />
                <div className="skeleton h-3 w-1/3" />
              </div>
            </div>
          ))}
        </div>
      ) : listings.length === 0 ? (
        <div className="text-center py-24">
          <ShoppingBag className="w-16 h-16 text-white/10 mx-auto mb-4" />
          <p className="text-white/40 text-lg">No listings yet</p>
          <p className="text-white/20 text-sm mt-1">
            Connect your wallet and list your first NFT
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {listings.map((listing) => (
            <NftCard
              key={listing.pubkey}
              mint={listing.mint}
              price={listing.price}
              seller={listing.seller}
            />
          ))}
        </div>
      )}
    </div>
  );
}
