"use client";

import { useWallet } from "@solana/wallet-adapter-react";
import { useState, useEffect } from "react";
import { getUmi } from "@/utils/umi";
import { walletAdapterIdentity } from "@metaplex-foundation/umi-signer-wallet-adapters";
import { fetchCandyMachine, mintV2, fetchCandyGuard, route, findAllowListProofPda } from "@metaplex-foundation/mpl-candy-machine";
import { publicKey, transactionBuilder, some, createSignerFromKeypair } from "@metaplex-foundation/umi";
import { setComputeUnitLimit } from "@metaplex-foundation/mpl-toolbox";

// Candy Machine config from environment overrides
const CANDY_MACHINE_ID = publicKey(process.env.NEXT_PUBLIC_CANDY_MACHINE_ID || "FPXXC2U9Usbnn1RVzypnTu1RGNFoxk24SsosyUxLTmKw");
const COLLECTION_MINT = publicKey(process.env.NEXT_PUBLIC_COLLECTION_MINT || "AboqEttcZadJZk98yZdbcing5DgXT3yN6oJn8HuqqHGZ");

export function MintSection() {
  const wallet = useWallet();
  const [loading, setLoading] = useState(false);
  const [candyMachine, setCandyMachine] = useState<any>(null);
  const [candyGuard, setCandyGuard] = useState<any>(null);
  const [userGroup, setUserGroup] = useState<string | null>(null);
  const [groupDetails, setGroupDetails] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    async function loadCandyMachine() {
      try {
        const umi = getUmi();
        const cm = await fetchCandyMachine(umi, CANDY_MACHINE_ID);
        setCandyMachine(cm);

        const guard = await fetchCandyGuard(umi, cm.mintAuthority);
        setCandyGuard(guard);
      } catch (e: any) {
        console.error("Failed to fetch candy machine", e);
      }
    }
    loadCandyMachine();
  }, []);

  useEffect(() => {
    async function loadUserGroupDetails() {
      if (!wallet.publicKey || !candyGuard) {
        setUserGroup(null);
        setGroupDetails(null);
        return;
      }
      try {
        const allowlistRes = await fetch(`/api/allowlist?wallet=${wallet.publicKey.toBase58()}`);
        const allowlistData = await allowlistRes.json();
        const groupLabel = allowlistData.group || "public";
        setUserGroup(groupLabel);
        
        const guardGroup = candyGuard.groups.find((g: any) => g.label === groupLabel);
        if (guardGroup) {
           setGroupDetails(guardGroup);
        } else {
           setGroupDetails(candyGuard.guards);
        }
      } catch (e: any) {
         console.error("Failed to load user group details", e);
      }
    }
    loadUserGroupDetails();
  }, [wallet.publicKey, candyGuard]);

  const handleMint = async () => {
    if (!wallet.connected || !wallet.publicKey) {
      setError("Please connect your wallet first");
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(null);

      const umi = getUmi().use(walletAdapterIdentity(wallet));
      const nftKeypair = umi.eddsa.generateKeypair();
      const nftSigner = createSignerFromKeypair(umi, nftKeypair);

      const cm = await fetchCandyMachine(umi, CANDY_MACHINE_ID);
      const candyGuard = await fetchCandyGuard(umi, cm.mintAuthority);

      // Fetch user's allowlist configuration
      const allowlistRes = await fetch(`/api/allowlist?wallet=${wallet.publicKey.toBase58()}`);
      const allowlistData = await allowlistRes.json();
      
      const groupLabel = allowlistData.group || "public";
      
      const guardGroup = candyGuard.groups.find((g: any) => g.label === groupLabel);
      if (!guardGroup) {
        throw new Error(`Group ${groupLabel} not configured on Candy Machine.`);
      }

      let builder = transactionBuilder().add(setComputeUnitLimit(umi, { units: 800_000 }));

      const hasAllowList = guardGroup.guards.allowList.__option === "Some";
      if (hasAllowList && allowlistData.proofArrays) {
        const merkleRoot = new Uint8Array(allowlistData.merkleRootArray);
        const merkleProof = allowlistData.proofArrays.map((arr: any) => new Uint8Array(arr));

        const proofPda = findAllowListProofPda(umi, {
          merkleRoot,
          user: umi.identity.publicKey,
          candyMachine: CANDY_MACHINE_ID,
          candyGuard: candyGuard.publicKey
        });

        const accountExists = await umi.rpc.getAccount(proofPda[0]).then(acc => acc.exists).catch(() => false);

        if (!accountExists) {
          builder = builder.add(
            route(umi, {
              candyMachine: CANDY_MACHINE_ID,
              candyGuard: candyGuard.publicKey,
              group: groupLabel,
              guard: "allowList",
              routeArgs: {
                path: "proof",
                merkleRoot,
                merkleProof,
              },
            })
          );
        }
      }

      // Dynamically build valid mintArgs depending on the active groups' limits/payments
      const mintArgs: any = {};
      
      if (guardGroup.guards.solPayment.__option === "Some") {
        const solPaymentDef = guardGroup.guards.solPayment.value;
        const destination = solPaymentDef.destination ? publicKey(solPaymentDef.destination) : umi.identity.publicKey;
        mintArgs.solPayment = some({ destination });
      }
      
      if (guardGroup.guards.mintLimit.__option === "Some") {
         mintArgs.mintLimit = some({ id: guardGroup.guards.mintLimit.value.id });
      }

      if (hasAllowList && allowlistData.merkleRootArray) {
        mintArgs.allowList = some({ merkleRoot: new Uint8Array(allowlistData.merkleRootArray) });
      }

      builder = builder.add(
          mintV2(umi, {
            candyMachine: CANDY_MACHINE_ID,
            nftMint: nftSigner,
            collectionMint: COLLECTION_MINT,
            collectionUpdateAuthority: candyMachine.authority,
            tokenStandard: candyMachine.tokenStandard,
            group: groupLabel,
            mintArgs,
          })
        );

      const tx = await builder.sendAndConfirm(umi, {
        confirm: { commitment: "confirmed" },
      });

      setSuccess(`Successfully minted! Tx: ${Buffer.from(tx.signature).toString('base64')}`);
      
      // Refresh CM state
      const refreshedCm = await fetchCandyMachine(umi, CANDY_MACHINE_ID);
      setCandyMachine(refreshedCm);
      
    } catch (e: any) {
      console.error("Mint failed", e);
      setError(e.message || "Minting failed. See console for details.");
    } finally {
      setLoading(false);
    }
  };

  if (!candyMachine) {
    return (
      <div className="glass-panel rounded-2xl p-8 text-center animate-pulse">
        <p className="text-white/60">Loading Candy Machine data...</p>
      </div>
    );
  }

  const itemsAvailable = Number(candyMachine.data.itemsAvailable);
  const itemsMinted = Number(candyMachine.itemsRedeemed);
  const itemsRemaining = itemsAvailable - itemsMinted;

  let displayPrice = "Free";
  let displayLimit = "Unlimited";
  let displayStartTime = "Now";
  let displayEndTime = "Never";

  if (groupDetails) {
    const guards = groupDetails.guards || groupDetails;
    
    if (guards.solPayment?.__option === "Some") {
      const lamports = Number(guards.solPayment.value.lamports.basisPoints);
      displayPrice = `${lamports / 1e9} SOL`;
    }
    
    if (guards.mintLimit?.__option === "Some") {
      displayLimit = `${guards.mintLimit.value.limit} NFTs per wallet`;
    }

    if (guards.startDate?.__option === "Some") {
      displayStartTime = new Date(Number(guards.startDate.value.date) * 1000).toLocaleString();
    }
    
    if (guards.endDate?.__option === "Some") {
      displayEndTime = new Date(Number(guards.endDate.value.date) * 1000).toLocaleString();
    }
  }

  return (
    <div className="glass-panel flex flex-col items-center justify-center rounded-2xl p-8 max-w-lg mx-auto shadow-2xl relative overflow-hidden">
      {/* Decorative background glow */}
      <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-1/2 bg-brand-500/20 blur-[60px] rounded-full pointer-events-none" />

      <h2 className="text-3xl font-bold text-white mb-2 z-10">Mint Access Pass</h2>
      <p className="text-white/60 text-center mb-8 z-10">
        Mint your Programmable NFT to unlock delegate functionality and on-chain metadata editing.
      </p>

      <div className="grid grid-cols-2 gap-4 w-full mb-8 z-10 text-center">
        <div className="bg-white/5 rounded-xl p-4 border border-white/10">
          <p className="text-white/50 text-xs font-semibold uppercase tracking-wider mb-1">Status</p>
          <div className="flex items-center justify-center gap-2">
            <div className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            <p className="text-white font-medium text-lg">Live</p>
          </div>
        </div>
        <div className="bg-white/5 rounded-xl p-4 border border-white/10">
          <p className="text-white/50 text-xs font-semibold uppercase tracking-wider mb-1">Remaining</p>
          <p className="text-white font-mono text-lg font-medium">{itemsRemaining} / {itemsAvailable}</p>
        </div>
      </div>

      {wallet.connected && userGroup && (
        <div className="w-full bg-white/5 rounded-xl border border-white/10 p-5 mb-8 z-10 text-sm shadow-inner backdrop-blur-sm">
          <h3 className="text-white font-bold mb-4 border-b border-white/10 pb-2 flex items-center justify-between">
            <span>Your Mint Status</span>
            <span className="text-xs font-mono bg-white/10 px-2 py-0.5 rounded text-white/70">
              Tier: <span className="text-brand-400 font-bold uppercase">{userGroup}</span>
            </span>
          </h3>
          <div className="grid grid-cols-2 gap-y-4 gap-x-4">
            <div>
              <p className="text-white/50 text-[10px] uppercase tracking-wider font-semibold">Price</p>
              <p className="text-white font-mono mt-0.5">{displayPrice}</p>
            </div>
            <div>
              <p className="text-white/50 text-[10px] uppercase tracking-wider font-semibold">Limit</p>
              <p className="text-white font-mono mt-0.5">{displayLimit}</p>
            </div>
            <div>
              <p className="text-white/50 text-[10px] uppercase tracking-wider font-semibold">Starts</p>
              <p className="text-white/80 font-mono text-xs mt-0.5">{displayStartTime}</p>
            </div>
            <div>
              <p className="text-white/50 text-[10px] uppercase tracking-wider font-semibold">Ends</p>
              <p className="text-white/80 font-mono text-xs mt-0.5">{displayEndTime}</p>
            </div>
          </div>
        </div>
      )}

      <button
        onClick={handleMint}
        disabled={loading || itemsRemaining === 0 || !wallet.connected}
        className="w-full relative group overflow-hidden rounded-xl bg-brand-600 px-6 py-4 text-white font-bold text-lg transition-all hover:scale-[1.02] hover:shadow-[0_0_30px_rgba(139,92,246,0.5)] disabled:opacity-50 disabled:hover:scale-100 disabled:cursor-not-allowed z-10"
      >
        <div className="absolute inset-0 bg-white/20 translate-y-full group-hover:translate-y-0 transition-transform duration-300 ease-out" />
        <span className="relative z-10 flex items-center justify-center gap-2">
          {loading ? (
            <>
              <svg className="animate-spin h-5 w-5 text-white" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
              </svg>
              Confirming...
            </>
          ) : !wallet.connected ? (
            "Connect Wallet to Mint"
          ) : itemsRemaining === 0 ? (
            "Sold Out"
          ) : (
            "Mint Now"
          )}
        </span>
      </button>

      {error && (
        <div className="mt-6 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-red-400 text-sm text-center w-full break-words z-10">
          {error}
        </div>
      )}

      {success && (
        <div className="mt-6 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 text-sm text-center w-full break-words z-10">
          {success}
        </div>
      )}
    </div>
  );
}
