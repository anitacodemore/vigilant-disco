"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { AuthorityControl } from "@/components/AuthorityControl";
import Link from "next/link";

export default function AuthorityPage() {
  const { connected } = useWallet();

  return (
    <div className="max-w-7xl mx-auto px-6 py-12">
      <div className="mb-4">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-white/40 hover:text-white/70 text-sm transition-colors"
        >
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
          </svg>
          Back to Dashboard
        </Link>
      </div>

      <div className="mb-12 text-center animate-in fade-in slide-in-from-bottom-4 duration-700">
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-4">
          Authority Control
        </h1>
        <p className="text-lg text-white/50 max-w-2xl mx-auto">
          Transfer update authority of your NFTs to the program's metadata delegate PDA, enabling holder-based metadata updates.
        </p>
      </div>

      <div className="animate-in fade-in duration-1000 delay-150 fill-mode-both">
        {!connected ? (
          <div className="glass-panel rounded-2xl p-12 text-center max-w-lg mx-auto">
            <p className="text-white/60 text-lg">Connect your wallet to manage NFT authorities.</p>
          </div>
        ) : (
          <div className="glass-panel rounded-2xl p-8 max-w-6xl mx-auto shadow-2xl relative overflow-hidden">
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-1/3 bg-amber-500/10 blur-[60px] rounded-full pointer-events-none" />
            <div className="relative z-10">
              <AuthorityControl />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
