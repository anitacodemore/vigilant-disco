"use client";

import { useEffect, useState, useCallback } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { fetchOwnedNfts, OwnedNft } from "@/lib/ownedNfts";
import { fetchAllListings, Listing } from "@/lib/fetchers";
import ListModal from "@/components/ListModal";
import UnlockModal from "@/components/UnlockModal";
import Link from "next/link";
import { RefreshCw, Wallet, Tag, Image as ImageIcon, Lock, Unlock, ShieldCheck, XCircle } from "lucide-react";

export default function MyNftsPage() {
  const { publicKey } = useWallet();
  const [nfts, setNfts] = useState<OwnedNft[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [loading, setLoading] = useState(false);
  const [listTarget, setListTarget] = useState<OwnedNft | null>(null);
  const [unlockTarget, setUnlockTarget] = useState<OwnedNft | null>(null);

  const loadData = useCallback(async () => {
    if (!publicKey) return;
    setLoading(true);
    try {
      const [owned, allListings] = await Promise.all([
        fetchOwnedNfts(publicKey.toBase58()),
        fetchAllListings(),
      ]);
      setNfts(owned);
      setListings(allListings);
    } finally {
      setLoading(false);
    }
  }, [publicKey]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isListed = (mint: string) => listings.some((l) => l.mint === mint);

  if (!publicKey) {
    return (
      <div className="animate-fade-in text-center py-24">
        <Wallet className="w-16 h-16 text-white/10 mx-auto mb-4" />
        <p className="text-white/40 text-lg">Connect your wallet</p>
        <p className="text-white/20 text-sm mt-1">
          Connect your wallet to view and list your NFTs
        </p>
      </div>
    );
  }

  return (
    <div className="animate-fade-in">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-white">My NFTs</h1>
          <p className="text-sm text-white/40 mt-1">
            {publicKey.toBase58().slice(0, 6)}...{publicKey.toBase58().slice(-4)}
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="flex items-center gap-2 px-4 py-2 rounded-xl bg-white/[0.04] border border-white/[0.06] text-sm text-white/60 hover:text-white hover:border-violet-500/30 transition-all disabled:opacity-40"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-2xl overflow-hidden border border-white/[0.06] bg-[#0e0e14]">
              <div className="aspect-square skeleton" />
              <div className="p-4 space-y-2">
                <div className="skeleton h-4 w-2/3" />
                <div className="skeleton h-8 w-full mt-2" />
              </div>
            </div>
          ))}
        </div>
      ) : nfts.length === 0 ? (
        <div className="text-center py-24">
          <ImageIcon className="w-16 h-16 text-white/10 mx-auto mb-4" />
          <p className="text-white/40 text-lg">No NFTs found</p>
          <p className="text-white/20 text-sm mt-1">
            This wallet doesn&apos;t own any NFTs from this collection
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-5">
          {nfts.map((nft) => {
            const listed = isListed(nft.mint);
            const locked = nft.state === "LOCKED";
            return (
              <div
                key={nft.mint}
                className="rounded-2xl border border-white/[0.06] bg-[#0e0e14] overflow-hidden"
              >
                {/* Image */}
                <div className="aspect-square relative overflow-hidden bg-[#14141c]">
                  {nft.image ? (
                    <img
                      src={nft.image}
                      alt={nft.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-white/20">
                      <ImageIcon className="w-12 h-12" />
                    </div>
                  )}

                  {/* Status badges */}
                  <div className="absolute top-3 right-3 flex flex-col gap-1.5">
                    {listed && (
                      <div className="bg-violet-500/80 backdrop-blur-md rounded-lg px-2.5 py-1 text-xs font-semibold text-white">
                        Listed
                      </div>
                    )}
                    {locked ? (
                      <div className="flex items-center gap-1 bg-red-500/70 backdrop-blur-md rounded-lg px-2 py-1">
                        <Lock className="w-3 h-3 text-white" />
                        <span className="text-xs font-semibold text-white">Locked</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 bg-emerald-500/70 backdrop-blur-md rounded-lg px-2 py-1">
                        <Unlock className="w-3 h-3 text-white" />
                        <span className="text-xs font-semibold text-white">Unlocked</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Info + Actions */}
                <div className="p-4">
                  <h3 className="font-semibold text-white text-sm truncate mb-3">
                    {nft.name || "Unknown"}
                  </h3>

                  {listed ? (
                    <div className="flex items-center gap-2">
                      <Link
                        href={`/nft/${nft.mint}`}
                        className="flex-1 block text-center py-2 rounded-xl bg-white/[0.06] text-white/50 text-sm hover:bg-white/[0.1] transition-colors"
                      >
                        View
                      </Link>
                      <button
                        onClick={() => setListTarget(nft)}
                        className="flex-1 py-2 rounded-xl bg-red-500/10 text-red-400 text-sm font-semibold hover:bg-red-500/20 transition-all flex items-center justify-center gap-1.5"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </div>
                  ) : locked ? (
                    <button
                      onClick={() => setUnlockTarget(nft)}
                      className="w-full py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white text-sm font-semibold hover:from-emerald-500 hover:to-teal-500 transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-500/20"
                    >
                      <Unlock className="w-3.5 h-3.5" />
                      Unlock to List
                    </button>
                  ) : (
                    <button
                      onClick={() => setListTarget(nft)}
                      className="w-full py-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-sm font-semibold hover:from-violet-500 hover:to-fuchsia-500 transition-all flex items-center justify-center gap-1.5 shadow-lg shadow-violet-500/20"
                    >
                      <Tag className="w-3.5 h-3.5" />
                      List for Sale
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* List Modal */}
      {listTarget && (
        <ListModal
          mint={listTarget.mint}
          name={listTarget.name}
          image={listTarget.image}
          isListed={isListed(listTarget.mint)}
          onClose={() => setListTarget(null)}
          onSuccess={loadData}
        />
      )}

      {/* Unlock Modal */}
      {unlockTarget && (
        <UnlockModal
          mint={unlockTarget.mint}
          name={unlockTarget.name}
          image={unlockTarget.image}
          onClose={() => setUnlockTarget(null)}
          onSuccess={loadData}
        />
      )}
    </div>
  );
}
