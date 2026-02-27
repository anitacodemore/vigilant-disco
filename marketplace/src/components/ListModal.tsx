"use client";

import { useState } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { getAssociatedTokenAddress, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { AUCTIONHOUSE_PROGRAM_ID, METADATA_PROGRAM_ID } from "@/lib/constants";
import { X, Tag, Loader2, XCircle } from "lucide-react";
import BN from "bn.js";

interface ListModalProps {
  mint: string;
  name: string;
  image: string;
  isListed?: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

export default function ListModal({ mint, name, image, isListed, onClose, onSuccess }: ListModalProps) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [price, setPrice] = useState("");
  const [status, setStatus] = useState("");

  const getProgramInfo = async () => {
    const programId = new PublicKey(AUCTIONHOUSE_PROGRAM_ID);
    const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);
    const nftMint = new PublicKey(mint);
    
    // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
    const sellerToken = await getAssociatedTokenAddress(nftMint, publicKey!);

    const [metadataPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer()],
      metaProgramId
    );
    const [masterEdition] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("edition")],
      metaProgramId
    );
    const [tokenRecord] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("token_record"), sellerToken.toBuffer()],
      metaProgramId
    );
    const [listingPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("listing"), nftMint.toBuffer()],
      programId
    );
    const [marketplaceConfig] = PublicKey.findProgramAddressSync(
      [Buffer.from("marketplace_config")],
      programId
    );

    const idlRes = await fetch("/auctionhouse.json");
    const idl = await idlRes.json();
    const { Program, AnchorProvider } = await import("@coral-xyz/anchor");

    const provider = new AnchorProvider(
      connection, 
      // @ts-ignore
      { publicKey, signTransaction: async (tx: Transaction) => tx, signAllTransactions: async (txs: Transaction[]) => txs }, 
      { preflightCommitment: "confirmed" }
    );
    const program = new Program(idl, provider) as any;

    return {
      program,
      nftMint,
      sellerToken,
      metadataPda,
      masterEdition,
      tokenRecord,
      listingPda,
      marketplaceConfig,
      metaProgramId
    };
  };

  const handleList = async () => {
    if (!publicKey || !price || parseFloat(price) <= 0) return;
    setStatus("Building transaction...");

    try {
      const {
        program, nftMint, sellerToken, metadataPda, masterEdition,
        tokenRecord, listingPda, marketplaceConfig, metaProgramId
      } = await getProgramInfo();

      const priceLamports = new BN(Math.floor(parseFloat(price) * 1e9));
      
      const txObj = await program.methods
        .listNft(priceLamports)
        .accounts({
          seller: publicKey,
          mint: nftMint,
          sellerToken,
          metadata: metadataPda,
          masterEdition,
          tokenRecord,
          listing: listingPda,
          marketplaceConfig,
          tokenMetadataProgram: metaProgramId,
          splTokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: PublicKey.default,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
        })
        .transaction();

      setStatus("Confirm in wallet...");
      const sig = await sendTransaction(txObj, connection, { skipPreflight: true });
      setStatus("Confirming on-chain...");
      await connection.confirmTransaction(sig, "confirmed");

      setStatus("Listed!");
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error("List error:", err);
      if (err.logs) console.error("Logs:", err.logs);
      const msg = err.message || "Unknown error";
      setStatus(`Error: ${msg.slice(0, 60)}`);
      setTimeout(() => setStatus(""), 5000);
    }
  };

  const handleCancelList = async () => {
    if (!publicKey) return;
    setStatus("Building transaction...");

    try {
      const {
        program, nftMint, sellerToken, metadataPda, masterEdition,
        tokenRecord, listingPda, marketplaceConfig, metaProgramId
      } = await getProgramInfo();

      const txObj = await program.methods
        .cancelListing()
        .accounts({
          seller: publicKey,
          mint: nftMint,
          sellerToken,
          metadata: metadataPda,
          masterEdition,
          tokenRecord,
          listing: listingPda,
          marketplaceConfig,
          tokenMetadataProgram: metaProgramId,
          splTokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: PublicKey.default,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
        })
        .transaction();

      setStatus("Confirm in wallet...");
      const sig = await sendTransaction(txObj, connection, { skipPreflight: true });
      setStatus("Confirming on-chain...");
      await connection.confirmTransaction(sig, "confirmed");

      setStatus("Unlisted!");
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error("Cancel List error:", err);
      if (err.logs) console.error("Logs:", err.logs);
      const msg = err.message || "Unknown error";
      setStatus(`Error: ${msg.slice(0, 60)}`);
      setTimeout(() => setStatus(""), 5000);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm" onClick={onClose}>
      <div
        className="relative w-full max-w-md mx-4 rounded-2xl border border-white/[0.08] bg-[#0e0e14] p-6 shadow-2xl animate-fade-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close */}
        <button onClick={onClose} className="absolute top-4 right-4 text-white/30 hover:text-white transition-colors">
          <X className="w-5 h-5" />
        </button>

        {/* Header */}
        <h2 className="text-lg font-bold text-white mb-5 flex items-center gap-2">
          {isListed ? <XCircle className="w-5 h-5 text-red-400" /> : <Tag className="w-5 h-5 text-violet-400" />}
          {isListed ? "Cancel NFT Listing" : "List NFT for Sale"}
        </h2>

        {/* NFT Preview */}
        <div className="flex items-center gap-4 mb-6 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
          {image ? (
            <img src={image} alt={name} className="w-14 h-14 rounded-lg object-cover" />
          ) : (
            <div className="w-14 h-14 rounded-lg bg-white/[0.06]" />
          )}
          <div>
            <p className="text-sm font-semibold text-white">{name}</p>
            <p className="text-xs text-white/30">{mint.slice(0, 8)}...{mint.slice(-4)}</p>
          </div>
        </div>

        {/* Price input - Only show when not listed */}
        {!isListed && (
          <>
            <label className="block text-xs text-white/40 mb-2">Price (SOL)</label>
            <div className="relative mb-6">
              <input
                type="number"
                step="0.01"
                min="0"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.5"
                className="w-full px-4 py-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white placeholder-white/20 outline-none focus:border-violet-500/50 transition-colors text-lg"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm text-white/30">SOL</span>
            </div>
          </>
        )}

        {/* Action button */}
        {isListed ? (
          <button
            onClick={handleCancelList}
            disabled={!!status}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-red-600 to-rose-600 text-white font-semibold hover:from-red-500 hover:to-rose-500 transition-all disabled:opacity-40 flex items-center justify-center gap-2 shadow-lg shadow-red-500/25"
          >
            {status ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {status}
              </>
            ) : (
              "Cancel Listing"
            )}
          </button>
        ) : (
          <button
            onClick={handleList}
            disabled={!price || parseFloat(price) <= 0 || !!status}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-semibold hover:from-violet-500 hover:to-fuchsia-500 transition-all disabled:opacity-40 flex items-center justify-center gap-2 shadow-lg shadow-violet-500/25"
          >
            {status ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                {status}
              </>
            ) : (
              "List for Sale"
            )}
          </button>
        )}
      </div>
    </div>
  );
}
