"use client";

import { useState, useEffect } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram } from "@solana/web3.js";
import { getUmi } from "@/utils/umi";
import { getCollectionNfts } from "@/utils/das";
import { walletAdapterIdentity } from "@metaplex-foundation/umi-signer-wallet-adapters";
import { fetchMetadataFromSeeds, updateV1 } from "@metaplex-foundation/mpl-token-metadata";
import { publicKey } from "@metaplex-foundation/umi";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PROGRAM_ID, TOKEN_METADATA_PROGRAM_ID, getProgram } from "@/utils/anchor";
import bs58 from "bs58";
import toast from "react-hot-toast";

const COLLECTION_MINT = process.env.NEXT_PUBLIC_COLLECTION_MINT || "";

interface NftAuthorityInfo {
  id: string;
  name: string;
  image: string;
  owner: string;
  currentAuthority: string;
  isYours: boolean;
  isDelegated: boolean;
  pdaAddress: string;
  isLocked: boolean;
}

export function AuthorityControl() {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [nfts, setNfts] = useState<NftAuthorityInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [transferring, setTransferring] = useState<string | null>(null);
  const [recovering, setRecovering] = useState<string | null>(null);
  const [batchTransferring, setBatchTransferring] = useState(false);
  const [recoverTarget, setRecoverTarget] = useState<{ nftId: string; address: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const fetchAndAnalyzeNfts = async () => {
    if (!wallet.publicKey) return;
    setLoading(true);
    setError(null);

    try {
      const assets = await getCollectionNfts(COLLECTION_MINT);
      const umi = getUmi();

      const analyzed: NftAuthorityInfo[] = await Promise.all(
        assets.map(async (asset: any) => {
          const mintPubkey = new PublicKey(asset.id);
          const [pda] = PublicKey.findProgramAddressSync(
            [Buffer.from("metadata_delegate"), mintPubkey.toBuffer()],
            PROGRAM_ID
          );

          let currentAuthority = "";
          try {
            const metadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(asset.id) });
            currentAuthority = metadata.updateAuthority.toString();
          } catch {
            currentAuthority = "unknown";
          }

          const isYours = currentAuthority === wallet.publicKey!.toBase58();
          const isDelegated = currentAuthority === pda.toBase58();
          const isLocked = asset.ownership?.delegated && asset.ownership?.frozen;

          return {
            id: asset.id,
            name: asset.content?.metadata?.name || "Unknown",
            image: asset.content?.links?.image || "",
            owner: asset.ownership?.owner || "",
            currentAuthority,
            isYours,
            isDelegated,
            pdaAddress: pda.toBase58(),
            isLocked: !!isLocked,
          };
        })
      );

      analyzed.sort((a, b) => {
        if (a.isYours && !b.isYours) return -1;
        if (!a.isYours && b.isYours) return 1;
        if (a.isDelegated && !b.isDelegated) return -1;
        if (!a.isDelegated && b.isDelegated) return 1;
        return a.name.localeCompare(b.name);
      });

      setNfts(analyzed);
    } catch (e: any) {
      console.error("Failed to fetch collection NFTs", e);
      setError(e.message || "Failed to load NFTs");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAndAnalyzeNfts();
  }, [wallet.publicKey]);

  const transferAuthority = async (nftId: string, pdaAddress: string) => {
    if (!wallet.connected || !wallet.publicKey) return;
    setTransferring(nftId);
    setError(null);

    try {
      const umi = getUmi().use(walletAdapterIdentity(wallet));
      const currentMetadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(nftId) });

      const { signature } = await updateV1(umi, {
        mint: publicKey(nftId),
        authority: umi.identity,
        newUpdateAuthority: publicKey(pdaAddress),
        data: {
          name: currentMetadata.name,
          symbol: currentMetadata.symbol,
          uri: currentMetadata.uri,
          sellerFeeBasisPoints: currentMetadata.sellerFeeBasisPoints,
          creators: currentMetadata.creators,
        },
      }).sendAndConfirm(umi);

      const sigBase58 = bs58.encode(signature);
      toast.success(
        <div className="flex flex-col gap-1">
          <span className="font-bold">Authority Transferred!</span>
          <a
            href={`https://explorer.solana.com/tx/${sigBase58}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-brand-400 hover:text-brand-300 underline"
          >
            View on Explorer
          </a>
        </div>,
        { duration: 8000 }
      );

      setNfts((prev) =>
        prev.map((n) =>
          n.id === nftId
            ? { ...n, isYours: false, isDelegated: true, currentAuthority: pdaAddress }
            : n
        )
      );
    } catch (e: any) {
      console.error("Transfer authority failed", e);
      setError(e.message || "Failed to transfer authority");
    } finally {
      setTransferring(null);
    }
  };

  const recoverNft = async (nftId: string, fromOwner: string, toAddress: string) => {
    if (!wallet.connected || !wallet.publicKey) return;
    setRecovering(nftId);
    setError(null);

    try {
      const mintPubkey = new PublicKey(nftId);
      const fromOwnerPubkey = new PublicKey(fromOwner);
      const toOwnerPubkey = new PublicKey(toAddress);

      const program = getProgram(connection, wallet as any);

      // Derive all required PDAs
      const [configPda] = PublicKey.findProgramAddressSync([Buffer.from("config_v2")], PROGRAM_ID);

      const [metadataPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer()],
        TOKEN_METADATA_PROGRAM_ID
      );

      const [masterEditionPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("edition")],
        TOKEN_METADATA_PROGRAM_ID
      );

      const fromToken = getAssociatedTokenAddressSync(mintPubkey, fromOwnerPubkey);
      const toToken = getAssociatedTokenAddressSync(mintPubkey, toOwnerPubkey);

      const [fromTokenRecord] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), fromToken.toBuffer()],
        TOKEN_METADATA_PROGRAM_ID
      );

      const [toTokenRecord] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), toToken.toBuffer()],
        TOKEN_METADATA_PROGRAM_ID
      );

      const [delegatePda] = PublicKey.findProgramAddressSync(
        [Buffer.from("delegate"), mintPubkey.toBuffer()],
        PROGRAM_ID
      );

      const txId = await program.methods
        .adminTransfer()
        .accounts({
          config: configPda,
          admin: wallet.publicKey,
          fromOwner: fromOwnerPubkey,
          mint: mintPubkey,
          metadata: metadataPda,
          masterEdition: masterEditionPda,
          fromToken,
          fromTokenRecord,
          toOwner: toOwnerPubkey,
          toToken,
          toTokenRecord,
          delegatePda,
          tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
          splTokenProgram: TOKEN_PROGRAM_ID,
          splAtaProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
        })
        .rpc({ commitment: "confirmed" });

      toast.success(
        <div className="flex flex-col gap-1">
          <span className="font-bold">NFT Recovered!</span>
          <a
            href={`https://explorer.solana.com/tx/${txId}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-brand-400 hover:text-brand-300 underline"
          >
            View on Explorer
          </a>
        </div>,
        { duration: 8000 }
      );

      setRecoverTarget(null);
      fetchAndAnalyzeNfts();
    } catch (e: any) {
      console.error("Recovery failed", e);
      setError(e.message || "Failed to recover NFT");
    } finally {
      setRecovering(null);
    }
  };

  const transferAll = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    const eligible = nfts.filter((n) => n.isYours && !n.isDelegated);
    if (eligible.length === 0) return;

    setBatchTransferring(true);
    setError(null);
    let successCount = 0;

    for (const nft of eligible) {
      try {
        await transferAuthority(nft.id, nft.pdaAddress);
        successCount++;
      } catch (e: any) {
        console.error(`Failed to transfer ${nft.id}`, e);
      }
    }

    toast.success(`Transferred authority for ${successCount}/${eligible.length} NFTs`);
    setBatchTransferring(false);
  };

  const eligibleCount = nfts.filter((n) => n.isYours && !n.isDelegated).length;
  const delegatedCount = nfts.filter((n) => n.isDelegated).length;

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center p-8">
        <svg className="animate-spin h-8 w-8 text-brand-500 mb-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
        </svg>
        <p className="text-white/50 animate-pulse">Loading collection NFTs...</p>
      </div>
    );
  }

  if (nfts.length === 0) {
    return (
      <div className="text-center p-6">
        <p className="text-white/50">No NFTs found in this collection yet.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Stats bar */}
      <div className="flex items-center justify-between">
        <div className="flex gap-4 text-sm">
          <span className="text-white/50">
            Total: <span className="text-white font-medium">{nfts.length}</span>
          </span>
          <span className="text-white/50">
            Delegated: <span className="text-emerald-400 font-medium">{delegatedCount}</span>
          </span>
          <span className="text-white/50">
            Eligible: <span className="text-brand-400 font-medium">{eligibleCount}</span>
          </span>
        </div>
        {eligibleCount > 0 && (
          <button
            onClick={transferAll}
            disabled={batchTransferring || !!transferring}
            className="px-4 py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-xl text-sm font-medium transition-all hover:shadow-[0_0_15px_rgba(139,92,246,0.3)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
          >
            {batchTransferring ? (
              <>
                <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Transferring All...
              </>
            ) : (
              <>Transfer All ({eligibleCount})</>
            )}
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm break-words">
          {error}
        </div>
      )}

      {/* Recover modal */}
      {recoverTarget && (
        <div className="p-4 rounded-xl bg-orange-500/5 border border-orange-500/20 space-y-3 animate-in slide-in-from-top-2">
          <div className="flex justify-between items-center">
            <h4 className="text-sm font-bold text-orange-400">Recover NFT</h4>
            <button onClick={() => setRecoverTarget(null)} className="text-white/50 hover:text-white text-sm">✕</button>
          </div>
          <p className="text-xs text-white/50">
            This will force-transfer the NFT to a new address, bypassing any PIN lock. The admin wallet signs the transaction.
          </p>
          <div>
            <label className="text-xs text-white/50 mb-1 block">Destination Wallet Address</label>
            <input
              type="text"
              value={recoverTarget.address}
              onChange={(e) => setRecoverTarget({ ...recoverTarget, address: e.target.value })}
              placeholder="Enter Solana address..."
              className="w-full bg-white/5 text-white text-sm rounded-lg px-3 py-2 border border-white/10 focus:border-orange-500 outline-none font-mono"
            />
          </div>
          <button
            onClick={() => {
              const nft = nfts.find((n) => n.id === recoverTarget.nftId);
              if (nft && recoverTarget.address) {
                recoverNft(recoverTarget.nftId, nft.owner, recoverTarget.address);
              }
            }}
            disabled={!recoverTarget.address || !!recovering}
            className="w-full py-2 bg-orange-600 hover:bg-orange-500 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
          >
            {recovering ? (
              <>
                <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                </svg>
                Recovering...
              </>
            ) : (
              "Confirm Recovery"
            )}
          </button>
        </div>
      )}

      {/* NFT list */}
      <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1 custom-scrollbar">
        {nfts.map((nft) => (
          <div
            key={nft.id}
            className="flex items-center gap-4 p-3 rounded-xl bg-white/[0.03] border border-white/5 hover:bg-white/[0.06] transition-colors"
          >
            {/* Thumbnail */}
            <div className="w-10 h-10 rounded-lg bg-white/5 overflow-hidden flex-shrink-0">
              {nft.image ? (
                <img src={nft.image} alt={nft.name} className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-white/20 text-xs">?</div>
              )}
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <p className="text-white text-sm font-medium truncate">{nft.name}</p>
              <p className="text-white/30 text-xs font-mono truncate">{nft.id.slice(0, 8)}...{nft.id.slice(-8)}</p>
            </div>

            {/* Status badges */}
            <div className="flex-shrink-0 flex items-center gap-2">
              {nft.isLocked && (
                <span className="text-xs px-2 py-1 rounded-full bg-red-500/10 border border-red-500/20 text-red-400 font-medium flex items-center gap-1">
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" /></svg>
                  Locked
                </span>
              )}
              {nft.isDelegated ? (
                <span className="text-xs px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 font-medium">
                  Delegated
                </span>
              ) : nft.isYours ? (
                <span className="text-xs px-2.5 py-1 rounded-full bg-brand-500/10 border border-brand-500/20 text-brand-400 font-medium">
                  Your Authority
                </span>
              ) : (
                <span className="text-xs px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-white/40 font-medium">
                  Other
                </span>
              )}
            </div>

            {/* Actions */}
            <div className="flex-shrink-0 flex items-center gap-2">
              {nft.isYours && !nft.isDelegated ? (
                <button
                  onClick={() => transferAuthority(nft.id, nft.pdaAddress)}
                  disabled={!!transferring || batchTransferring}
                  className="px-3 py-1.5 bg-brand-600 hover:bg-brand-500 text-white rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {transferring === nft.id ? (
                    <svg className="animate-spin h-4 w-4" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                    </svg>
                  ) : (
                    "Transfer"
                  )}
                </button>
              ) : null}

              <button
                onClick={() => setRecoverTarget({ nftId: nft.id, address: "" })}
                disabled={!!recovering || !nft.owner}
                className="px-3 py-1.5 bg-orange-500/20 hover:bg-orange-500/30 text-orange-400 rounded-lg text-xs font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                title="Admin force-transfer (bypasses PIN)"
              >
                Recover
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
