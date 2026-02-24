"use client";

import { useState } from "react";
import { useWallet, useConnection } from "@solana/wallet-adapter-react";
import { PublicKey, Transaction } from "@solana/web3.js";
import { PNFT_GATE_PROGRAM_ID, METADATA_PROGRAM_ID } from "@/lib/constants";
import { X, Unlock, Loader2, KeyRound } from "lucide-react";

const TOKEN_PROGRAM_ID = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM_ID = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");

function findAta(mint: PublicKey, owner: PublicKey): PublicKey {
  const [ata] = PublicKey.findProgramAddressSync(
    [owner.toBuffer(), TOKEN_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    ATA_PROGRAM_ID
  );
  return ata;
}

// SHA-256 hash in the browser
async function sha256(message: string): Promise<number[]> {
  const encoder = new TextEncoder();
  const data = encoder.encode(message);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data.buffer as ArrayBuffer);
  return Array.from(new Uint8Array(hashBuffer));
}

interface UnlockModalProps {
  mint: string;
  name: string;
  image: string;
  onClose: () => void;
  onSuccess: () => void;
}

export default function UnlockModal({ mint, name, image, onClose, onSuccess }: UnlockModalProps) {
  const { publicKey, sendTransaction } = useWallet();
  const { connection } = useConnection();
  const [pin, setPin] = useState("");
  const [status, setStatus] = useState("");

  const handleUnlock = async () => {
    if (!publicKey || !pin) return;
    setStatus("Building transaction...");

    try {
      const pnftGateProgramId = new PublicKey(PNFT_GATE_PROGRAM_ID);
      const metaProgramId = new PublicKey(METADATA_PROGRAM_ID);
      const nftMint = new PublicKey(mint);

      // Hash PIN
      const pinHash = await sha256(pin);

      const tokenAccount = findAta(nftMint, publicKey);

      // Metaplex PDAs
      const [metadataPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer()],
        metaProgramId
      );
      const [masterEdition] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("edition")],
        metaProgramId
      );
      const [tokenRecord] = PublicKey.findProgramAddressSync(
        [Buffer.from("metadata"), metaProgramId.toBuffer(), nftMint.toBuffer(), Buffer.from("token_record"), tokenAccount.toBuffer()],
        metaProgramId
      );

      // pnft_gate PDAs
      const [delegatePda] = PublicKey.findProgramAddressSync(
        [Buffer.from("delegate"), nftMint.toBuffer()],
        pnftGateProgramId
      );
      const [delegateRecord] = PublicKey.findProgramAddressSync(
        [
          Buffer.from("metadata"),
          metaProgramId.toBuffer(),
          nftMint.toBuffer(),
          Buffer.from("locked_transfer_delegate"),
          publicKey.toBuffer(),
          delegatePda.toBuffer(),
        ],
        metaProgramId
      );
      const [pinHashPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("pin"), publicKey.toBuffer(), nftMint.toBuffer()],
        pnftGateProgramId
      );
      const [configPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("config_v2")],
        pnftGateProgramId
      );

      // Load IDL
      const idlRes = await fetch("/pnft_gate.json");
      const idl = await idlRes.json();
      const { Program, AnchorProvider } = await import("@coral-xyz/anchor");

      // @ts-ignore
      const provider = new AnchorProvider(connection, { publicKey, signTransaction: async (tx: Transaction) => tx, signAllTransactions: async (txs: Transaction[]) => txs }, { preflightCommitment: "confirmed" });
      const program = new Program(idl, provider) as any;

      const txObj = await program.methods
        .optOut(pinHash)
        .accounts({
          config: configPda,
          owner: publicKey,
          pinHashAccount: pinHashPda,
          mint: nftMint,
          token: tokenAccount,
          metadata: metadataPda,
          masterEdition: masterEdition,
          tokenRecord: tokenRecord,
          delegateRecord: delegateRecord,
          delegatePda: delegatePda,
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

      setStatus("Unlocked!");
      setTimeout(() => {
        onSuccess();
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error("Unlock error:", err);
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
        <button onClick={onClose} className="absolute top-4 right-4 text-white/30 hover:text-white transition-colors">
          <X className="w-5 h-5" />
        </button>

        <h2 className="text-lg font-bold text-white mb-5 flex items-center gap-2">
          <Unlock className="w-5 h-5 text-emerald-400" />
          Unlock NFT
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

        {/* PIN input */}
        <label className="block text-xs text-white/40 mb-2 flex items-center gap-1">
          <KeyRound className="w-3 h-3" />
          Enter your PIN
        </label>
        <input
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="Enter PIN"
          className="w-full px-4 py-3 rounded-xl bg-white/[0.04] border border-white/[0.08] text-white placeholder-white/20 outline-none focus:border-emerald-500/50 transition-colors text-lg mb-6"
        />

        {/* Unlock button */}
        <button
          onClick={handleUnlock}
          disabled={!pin || !!status}
          className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-semibold hover:from-emerald-500 hover:to-teal-500 transition-all disabled:opacity-40 flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/25"
        >
          {status ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {status}
            </>
          ) : (
            <>
              <Unlock className="w-4 h-4" />
              Unlock NFT
            </>
          )}
        </button>
      </div>
    </div>
  );
}
