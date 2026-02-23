"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { MintSection } from "@/components/MintSection";

export default function MintPage() {
  const { connected } = useWallet();

  return (
    <div className="max-w-7xl mx-auto px-6 py-12">
      <div className="mb-12 text-center animate-in fade-in slide-in-from-bottom-4 duration-700">
        <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight text-white mb-4">
          Terminal Minting
        </h1>
        <p className="text-lg text-white/50 max-w-2xl mx-auto">
          Obtain a Programmable NFT to gain priority access to the Terminal's smart contract capabilities.
        </p>
      </div>

      <div className="animate-in fade-in duration-1000 delay-150 fill-mode-both">
        <MintSection />
      </div>
    </div>
  );
}
