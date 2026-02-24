"use client";

import { useEffect, useState, useCallback } from "react";
import { useParams } from "next/navigation";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import {
  PublicKey,
  Transaction,
  ComputeBudgetProgram,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddress,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import {
  fetchNftMetadata,
  fetchAllListings,
  fetchTokenState,
  NftMetadata,
  Listing,
} from "@/lib/fetchers";
import {
  AUCTIONHOUSE_PROGRAM_ID,
  METADATA_PROGRAM_ID,
} from "@/lib/constants";
import {
  ArrowLeft,
  ShoppingCart,
  ExternalLink,
  Lock,
  Unlock,
  Tag,
  Loader2,
} from "lucide-react";
import Link from "next/link";

export default function NftDetailPage() {
  const params = useParams();
  const mint = params.mint as string;
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();

  const [meta, setMeta] = useState<NftMetadata | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [tokenState, setTokenState] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [txStatus, setTxStatus] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [metaData, listings] = await Promise.all([
        fetchNftMetadata(mint),
        fetchAllListings(),
      ]);
      setMeta(metaData);
      const found = listings.find((l) => l.mint === mint);
      setListing(found || null);

      // Check token state if wallet connected
      if (publicKey) {
        const state = await fetchTokenState(mint, publicKey.toBase58());
        setTokenState(state);
      }
    } finally {
      setLoading(false);
    }
  }, [mint, publicKey]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const shortAddr = (addr: string) => addr.slice(0, 6) + "..." + addr.slice(-4);

  const handleBuy = async () => {
    if (!publicKey || !listing) return;
    setTxStatus("Building transaction...");

    try {
      const programId = new PublicKey(AUCTIONHOUSE_PROGRAM_ID);
      const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);
      const nftMint = new PublicKey(mint);
      const seller = new PublicKey(listing.seller);

      const [marketplaceConfig] = PublicKey.findProgramAddressSync(
        [Buffer.from("marketplace_config")],
        programId
      );
      const [listingPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("listing"), nftMint.toBuffer()],
        programId
      );
      const [metadataPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer()],
        metaProgramId
      );
      const [masterEdition] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("edition")],
        metaProgramId
      );

      const fromToken = await getAssociatedTokenAddress(nftMint, seller);
      const toToken = await getAssociatedTokenAddress(nftMint, publicKey);

      const [fromTokenRecord] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("token_record"), fromToken.toBuffer()],
        metaProgramId
      );
      const [toTokenRecord] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("token_record"), toToken.toBuffer()],
        metaProgramId
      );

      // Fetch treasury from config
      const configInfo = await connection.getAccountInfo(marketplaceConfig);
      if (!configInfo) throw new Error("Marketplace not initialized");
      // treasury is at offset 8 (disc) + 32 (admin) + 2 (fee_bps) = 42
      const treasury = new PublicKey(configInfo.data.subarray(42, 74));

      // Build the auctionhouse IDL
      const idlPath = "/auctionhouse.json";
      let idl;
      try {
        const res = await fetch(idlPath);
        idl = await res.json();
      } catch {
        throw new Error("Could not load IDL. Place auctionhouse.json in public/");
      }

      const { Program, AnchorProvider } = await import("@coral-xyz/anchor");

      // @ts-ignore - wallet adapter compatibility
      const provider = new AnchorProvider(connection, { publicKey, signTransaction: async (tx: Transaction) => tx, signAllTransactions: async (txs: Transaction[]) => txs }, { preflightCommitment: "confirmed" });
      const program = new Program(idl, provider) as any;

      const txObj = await program.methods
        .buyNft()
        .accounts({
          marketplaceConfig,
          listing: listingPda,
          buyer: publicKey,
          seller,
          treasury,
          mint: nftMint,
          metadata: metadataPda,
          masterEdition,
          fromToken,
          fromTokenRecord,
          toToken,
          toTokenRecord,
          tokenMetadataProgram: metaProgramId,
          splTokenProgram: TOKEN_PROGRAM_ID,
          splAtaProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: PublicKey.default,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
        })
        .transaction();

      const computeIx = ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 });
      txObj.instructions.unshift(computeIx);

      setTxStatus("Confirm in your wallet...");
      const sig = await sendTransaction(txObj, connection, { skipPreflight: true });
      setTxStatus("Confirming on-chain...");
      await connection.confirmTransaction(sig, "confirmed");

      setTxStatus("Purchased successfully!");
      setTimeout(() => {
        setTxStatus("");
        loadData();
      }, 2000);
    } catch (err: any) {
      console.error(err);
      setTxStatus(`Error: ${err.message?.slice(0, 60)}`);
      setTimeout(() => setTxStatus(""), 4000);
    }
  };

  if (loading) {
    return (
      <div className="animate-fade-in max-w-4xl mx-auto">
        <div className="flex gap-8 flex-col md:flex-row">
          <div className="w-full md:w-1/2 aspect-square skeleton rounded-2xl" />
          <div className="w-full md:w-1/2 space-y-4">
            <div className="skeleton h-8 w-2/3" />
            <div className="skeleton h-5 w-1/3" />
            <div className="skeleton h-12 w-full mt-8" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="animate-fade-in max-w-4xl mx-auto">
      <Link
        href="/"
        className="inline-flex items-center gap-2 text-sm text-white/40 hover:text-white/80 transition-colors mb-6"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to listings
      </Link>

      <div className="flex gap-8 flex-col md:flex-row">
        {/* Image */}
        <div className="w-full md:w-1/2">
          <div className="aspect-square rounded-2xl overflow-hidden border border-white/[0.06] bg-[#0e0e14]">
            {meta?.image ? (
              <img
                src={meta.image}
                alt={meta.name}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-white/20">
                <ShoppingCart className="w-16 h-16" />
              </div>
            )}
          </div>
        </div>

        {/* Details */}
        <div className="w-full md:w-1/2">
          <h1 className="text-2xl font-bold text-white">
            {meta?.name || "Unknown NFT"}
          </h1>
          {meta?.symbol && (
            <span className="text-sm text-violet-400 font-medium">
              {meta.symbol}
            </span>
          )}

          {/* Mint address */}
          <div className="mt-4 px-4 py-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
            <p className="text-xs text-white/30 mb-1">Mint Address</p>
            <a
              href={`https://explorer.solana.com/address/${mint}?cluster=devnet`}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-white/60 hover:text-violet-400 transition-colors flex items-center gap-1"
            >
              {shortAddr(mint)}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          {/* Listing info */}
          {listing ? (
            <div className="mt-4 p-5 rounded-xl bg-gradient-to-br from-violet-500/10 to-fuchsia-500/10 border border-violet-500/20">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <Tag className="w-4 h-4 text-violet-400" />
                  <span className="text-sm text-white/60">Price</span>
                </div>
                <span className="text-2xl font-bold text-white">
                  {listing.price} <span className="text-sm text-white/40">SOL</span>
                </span>
              </div>

              <p className="text-xs text-white/30 mb-4">
                Seller: {shortAddr(listing.seller)}
              </p>

              {/* Buy button */}
              {publicKey && publicKey.toBase58() !== listing.seller ? (
                <button
                  onClick={handleBuy}
                  disabled={!!txStatus}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-semibold hover:from-violet-500 hover:to-fuchsia-500 transition-all disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg shadow-violet-500/25 hover:shadow-violet-500/40"
                >
                  {txStatus ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      {txStatus}
                    </>
                  ) : (
                    <>
                      <ShoppingCart className="w-4 h-4" />
                      Buy Now
                    </>
                  )}
                </button>
              ) : publicKey && publicKey.toBase58() === listing.seller ? (
                <p className="text-center text-sm text-white/40 py-3">
                  This is your listing
                </p>
              ) : (
                <p className="text-center text-sm text-white/40 py-3">
                  Connect wallet to buy
                </p>
              )}
            </div>
          ) : (
            <div className="mt-4 p-5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
              <p className="text-sm text-white/40 text-center">
                Not currently listed
              </p>
            </div>
          )}

          {/* Token state badge */}
          {tokenState && (
            <div className="mt-4 flex items-center gap-2">
              {tokenState === "LOCKED" ? (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20">
                  <Lock className="w-3.5 h-3.5 text-red-400" />
                  <span className="text-xs text-red-400 font-medium">Locked</span>
                </div>
              ) : tokenState === "UNLOCKED" ? (
                <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-green-500/10 border border-green-500/20">
                  <Unlock className="w-3.5 h-3.5 text-green-400" />
                  <span className="text-xs text-green-400 font-medium">Unlocked</span>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
