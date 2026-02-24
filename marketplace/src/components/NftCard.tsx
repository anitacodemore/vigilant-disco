"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchNftMetadata, NftMetadata } from "@/lib/fetchers";
import { ShoppingCart } from "lucide-react";

interface NftCardProps {
  mint: string;
  price: number;
  seller: string;
}

export default function NftCard({ mint, price, seller }: NftCardProps) {
  const [meta, setMeta] = useState<NftMetadata | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchNftMetadata(mint)
      .then(setMeta)
      .finally(() => setLoading(false));
  }, [mint]);

  const shortSeller = seller.slice(0, 4) + "..." + seller.slice(-4);

  return (
    <Link
      href={`/nft/${mint}`}
      className="group block rounded-2xl border border-white/[0.06] bg-[#0e0e14] overflow-hidden hover:border-violet-500/30 hover:shadow-xl hover:shadow-violet-500/[0.08] transition-all duration-300 hover:-translate-y-1"
    >
      {/* Image */}
      <div className="aspect-square relative overflow-hidden bg-[#14141c]">
        {loading ? (
          <div className="w-full h-full skeleton" />
        ) : meta?.image ? (
          <img
            src={meta.image}
            alt={meta.name}
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/20">
            <ShoppingCart className="w-12 h-12" />
          </div>
        )}

        {/* Price badge */}
        <div className="absolute top-3 right-3 bg-black/60 backdrop-blur-md rounded-lg px-3 py-1.5 border border-white/[0.08]">
          <span className="text-sm font-bold text-white">{price} SOL</span>
        </div>
      </div>

      {/* Info */}
      <div className="p-4">
        <h3 className="font-semibold text-white truncate text-sm">
          {loading ? (
            <span className="skeleton inline-block w-24 h-4" />
          ) : (
            meta?.name || "Unknown NFT"
          )}
        </h3>
        <p className="text-xs text-white/40 mt-1.5">
          Seller: <span className="text-white/60">{shortSeller}</span>
        </p>
      </div>
    </Link>
  );
}
