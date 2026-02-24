"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Store } from "lucide-react";

const WalletMultiButtonDynamic = dynamic(
  async () =>
    (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false }
);

export default function Navbar() {
  return (
    <nav className="sticky top-0 z-50 backdrop-blur-xl bg-[#0a0a0f]/80 border-b border-white/[0.06]">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 group">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center shadow-lg shadow-violet-500/25 group-hover:shadow-violet-500/40 transition-shadow">
            <Store className="w-5 h-5 text-white" />
          </div>
          <span className="text-lg font-bold bg-gradient-to-r from-white to-white/60 bg-clip-text text-transparent">
            Marketplace
          </span>
        </Link>

        <div className="flex items-center gap-4">
          <Link
            href="/"
            className="text-sm text-white/50 hover:text-white/90 transition-colors px-3 py-1.5"
          >
            Browse
          </Link>
          <Link
            href="/my-nfts"
            className="text-sm text-white/50 hover:text-white/90 transition-colors px-3 py-1.5"
          >
            My NFTs
          </Link>
          <WalletMultiButtonDynamic
            style={{
              background: "linear-gradient(135deg, #7c3aed, #a855f7)",
              borderRadius: "0.75rem",
              height: "2.5rem",
              fontSize: "0.875rem",
              fontWeight: 600,
            }}
          />
        </div>
      </div>
    </nav>
  );
}
