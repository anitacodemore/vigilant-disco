"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { ClientWalletButton } from "@/components/ClientWalletButton";
import { NftDashboard } from "@/components/NftDashboard";
import Link from "next/link";

export default function Home() {
  const { connected, publicKey } = useWallet();

  return (
    <div className="max-w-7xl mx-auto px-6 py-6">
      {!connected ? (
        <div className="flex flex-col items-center justify-center min-h-[60vh] text-center space-y-8 animate-in fade-in duration-700">
          <div className="space-y-4 max-w-2xl">
            <h1 className="text-5xl md:text-6xl font-extrabold tracking-tight bg-clip-text text-transparent bg-gradient-to-br from-brand-500 via-sky-400 to-emerald-400 pb-2">
              Candy Terminal
            </h1>
            <p className="text-xl text-white/60">
              The ultimate hub for minting, locking, and updating your pNFTs on Solana. Connect your wallet to enter the terminal.
            </p>
          </div>
          <div className="scale-110">
            <ClientWalletButton />
          </div>
        </div>
      ) : (
        <div className="space-y-6 animate-in slide-in-from-bottom-4 duration-500">
          <div className="glass-panel rounded-2xl p-8 flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold bg-clip-text text-transparent bg-gradient-to-r from-white to-white/70">
                Welcome Back
              </h2>
              <p className="text-white/50 font-mono mt-1">
                {publicKey?.toBase58().slice(0, 4)}...{publicKey?.toBase58().slice(-4)}
              </p>
            </div>
            <div className="px-4 py-2 rounded-full bg-brand-500/10 border border-brand-500/20 text-brand-400 font-medium text-sm">
              Devnet Connected
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="glass-panel rounded-2xl p-6 hover:shadow-[0_0_20px_rgba(139,92,246,0.15)] transition-shadow">
              <h3 className="text-lg font-semibold text-white">Mint NFTs</h3>
              <p className="text-white/50 text-sm mt-2 mb-4">Mint new Programmable NFTs directly from the Candy Machine.</p>
              <Link href="/mint" className="block text-center w-full py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors text-sm font-medium">
                Go to Mint
              </Link>
            </div>

            <div className="glass-panel rounded-2xl p-6 hover:shadow-[0_0_20px_rgba(245,158,11,0.15)] transition-shadow">
              <h3 className="text-lg font-semibold text-white">Authority Control</h3>
              <p className="text-white/50 text-sm mt-2 mb-4">Transfer update authority to the program PDA for holder metadata updates.</p>
              <Link href="/authority" className="block text-center w-full py-2 px-4 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition-colors text-sm font-medium">
                Go to Authority
              </Link>
            </div>
            
            <div className="glass-panel rounded-2xl p-6 md:col-span-2 shadow-xl shadow-sky-900/10">
              <h3 className="text-lg font-semibold text-white mb-4 flex items-center gap-2">
                <svg className="w-5 h-5 text-sky-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10" />
                </svg>
                Your Collection
              </h3>
              <NftDashboard />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
