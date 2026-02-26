"use client";

import { useState, useEffect } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, SystemProgram, Transaction, TransactionInstruction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PROGRAM_ID, TOKEN_METADATA_PROGRAM_ID, getProgram } from "@/utils/anchor";
import { getUmi } from "@/utils/umi";
import { walletAdapterIdentity } from "@metaplex-foundation/umi-signer-wallet-adapters";
import { fetchMetadataFromSeeds, updateV1, fetchTokenRecord, findTokenRecordPda, TokenState, transferV1, revokeCollectionV1, TokenStandard } from "@metaplex-foundation/mpl-token-metadata";
import { publicKey } from "@metaplex-foundation/umi";
import { toWeb3JsInstruction } from '@metaplex-foundation/umi-web3js-adapters';
import { useConnection } from "@solana/wallet-adapter-react";
import bs58 from "bs58";
import toast from "react-hot-toast";

export function NftCard({ nft, onActionComplete }: { nft: any; onActionComplete: () => void }) {
  const wallet = useWallet();
  const { connection } = useConnection();
  const [loading, setLoading] = useState<string | null>(null);
  const [showMetadataParams, setShowMetadataParams] = useState(false);
  const [showPinModal, setShowPinModal] = useState<"lock" | "unlock" | "transfer" | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [transferAddress, setTransferAddress] = useState("");
  const [newName, setNewName] = useState(nft.content?.metadata?.name || "");
  const [newUri, setNewUri] = useState(nft.content?.json_uri || "");
  const [error, setError] = useState<string | null>(null);
  const [actualIsLocked, setActualIsLocked] = useState<boolean | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const [txSignature, setTxSignature] = useState<string | null>(null);

  const mintPubkey = new PublicKey(nft.id);

  const showTxToast = (signature: string, action: string) => {
    toast.success(
      <div className="flex flex-col gap-1">
        <span className="font-bold">{action} Successful!</span>
        <a 
          href={`https://explorer.solana.com/tx/${signature}?cluster=devnet`} 
          target="_blank" 
          rel="noopener noreferrer"
          className="text-xs text-brand-400 hover:text-brand-300 underline"
        >
          View on Explorer
        </a>
      </div>,
      { duration: 8000 }
    );
  };

  // Derive PDA
  const [metadataDelegatePda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata_delegate"), mintPubkey.toBuffer()],
    PROGRAM_ID
  );

  const authorities = nft.authorities || [];
  const isDelegatedMetadata = authorities.some(
    (a: any) => a.address === metadataDelegatePda.toBase58() && a.scopes.includes("full")
  ) || false;
  
  useEffect(() => {
    let mounted = true;
    const fetchState = async () => {
      try {
        const umi = getUmi();
        // The owner of the NFT is the wallet connected, or we can use nft.ownership.owner
        const ownerPk = wallet.publicKey ? wallet.publicKey.toBase58() : nft.ownership?.owner;
        if (!ownerPk) return;
        
        const tokenAccount = getAssociatedTokenAddressSync(mintPubkey, new PublicKey(ownerPk));
        const tokenRecordPda = findTokenRecordPda(umi, {
          mint: publicKey(nft.id),
          token: publicKey(tokenAccount.toBase58())
        });
        const tokenRecord = await fetchTokenRecord(umi, tokenRecordPda);
        if (mounted) {
          setActualIsLocked(tokenRecord.state === TokenState.Locked);
        }
      } catch (e: any) {
        if (mounted) {
          setActualIsLocked(false);
        }
      }
    };
    if (nft?.id) fetchState();
    return () => { mounted = false; };
  }, [nft, wallet.publicKey]);

  const isLocked = actualIsLocked !== null ? actualIsLocked : (nft.ownership?.delegated && nft.ownership?.frozen);

  const hashPin = async (pin: string) => {
    const encoder = new TextEncoder();
    const data = encoder.encode(pin);
    const hashBuffer = await crypto.subtle.digest("SHA-256", data as unknown as ArrayBuffer);
    return Array.from(new Uint8Array(hashBuffer));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(nft.id);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  const getSystemPdas = (walletPublicKey: PublicKey) => {
    const program = getProgram(connection, wallet as any);
    const tokenAccount = getAssociatedTokenAddressSync(mintPubkey, walletPublicKey);

    const [configPda] = PublicKey.findProgramAddressSync([Buffer.from("config_v2")], PROGRAM_ID);
    const [metadataPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );
    const [masterEditionPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("edition")],
      TOKEN_METADATA_PROGRAM_ID
    );
    const [tokenRecordPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("metadata"), TOKEN_METADATA_PROGRAM_ID.toBuffer(), mintPubkey.toBuffer(), Buffer.from("token_record"), tokenAccount.toBuffer()],
      TOKEN_METADATA_PROGRAM_ID
    );
    const [delegatePda] = PublicKey.findProgramAddressSync(
      [Buffer.from("delegate"), mintPubkey.toBuffer()],
      PROGRAM_ID
    );
    const [delegateRecordPda] = PublicKey.findProgramAddressSync(
      [
        Buffer.from("metadata"),
        TOKEN_METADATA_PROGRAM_ID.toBuffer(),
        mintPubkey.toBuffer(),
        Buffer.from("delegate_record"),
        Buffer.from("LockedTransfer"),
        mintPubkey.toBuffer(),
        delegatePda.toBuffer(),
        walletPublicKey.toBuffer(),
      ],
      TOKEN_METADATA_PROGRAM_ID
    );
    const [pinHashPda] = PublicKey.findProgramAddressSync(
      [Buffer.from("pin"), walletPublicKey.toBuffer(), mintPubkey.toBuffer()],
      PROGRAM_ID
    );

    return {
      program, tokenAccount, configPda, metadataPda, masterEditionPda, tokenRecordPda, delegatePda, delegateRecordPda, pinHashPda
    };
  };

  const handleDelegate = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    try {
      setLoading("delegate");
      setError(null);
      const umi = getUmi().use(walletAdapterIdentity(wallet));
      const currentMetadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(nft.id) });

      const { signature } = await updateV1(umi, {
        mint: publicKey(nft.id),
        authority: umi.identity,
        newUpdateAuthority: publicKey(metadataDelegatePda.toBase58()),
        data: {
          name: currentMetadata.name,
          symbol: currentMetadata.symbol,
          uri: currentMetadata.uri,
          sellerFeeBasisPoints: currentMetadata.sellerFeeBasisPoints,
          creators: currentMetadata.creators,
        },
      }).sendAndConfirm(umi);

      const sigBase58 = bs58.encode(signature);
      setTxSignature(sigBase58);
      showTxToast(sigBase58, "Delegate Metadata");
      onActionComplete();
    } catch (e: any) {
      console.error(e);
      setError(e.message || "Failed to delegate authority");
    } finally {
      setLoading(null);
    }
  };

  const handleUpdateMetadata = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    try {
      setLoading("update");
      setError(null);

      const umi = getUmi().use(walletAdapterIdentity(wallet));
      const currentMetadata = await fetchMetadataFromSeeds(umi, { mint: publicKey(nft.id) });

      const { program, tokenAccount, metadataPda, delegatePda } = getSystemPdas(wallet.publicKey);

      // Build creators
      const rawCreators = currentMetadata.creators.__option === "Some" ? currentMetadata.creators.value : [];
      const creatorsData = rawCreators.map((c: any) => ({
        address: new PublicKey(c.address),
        verified: c.verified,
        share: c.share,
      }));

      // Derive name record PDA for uniqueness check
      const normalizedName = newName.toLowerCase().trim();
      const [nameRecordPda] = PublicKey.findProgramAddressSync(
        [Buffer.from("name_record"), Buffer.from(normalizedName)],
        PROGRAM_ID
      );

      const tx = await program.methods
        .updateMetadataDelegated(newName, currentMetadata.symbol, newUri, creatorsData)
        .accounts({
          holder: wallet.publicKey,
          mint: mintPubkey,
          tokenAccount: tokenAccount,
          metadata: metadataPda,
          metadataDelegatePda: metadataDelegatePda,
          nameRecord: nameRecordPda,
          tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
          systemProgram: SystemProgram.programId,
        })
        .rpc();

      setTxSignature(tx);
      showTxToast(tx, "Update Metadata");
      setShowMetadataParams(false);
      onActionComplete();
    } catch (e: any) {
      console.error(e);
      setError(e.message || "Failed to update metadata");
    } finally {
      setLoading(null);
    }
  };

  const executeLock = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    if (pinInput.length !== 4) {
      setError("Please enter a 4-digit PIN.");
      return;
    }
    
    try {
      setLoading("lock");
      setError(null);
      
      const p = getSystemPdas(wallet.publicKey);
      const pinHashArray = await hashPin(pinInput);
      
      const setPinIx = await p.program.methods.setPin(pinHashArray).accounts({
        owner: wallet.publicKey,
        mint: mintPubkey,
        pinHash: p.pinHashPda,
        systemProgram: SystemProgram.programId,
      }).instruction();
      
      const txId = await p.program.methods.optIn().accounts({
        owner: wallet.publicKey,
        mint: mintPubkey,
        token: p.tokenAccount,
        metadata: p.metadataPda,
        masterEdition: p.masterEditionPda,
        tokenRecord: p.tokenRecordPda,
        delegateRecord: p.delegateRecordPda,
        delegatePda: p.delegatePda,
        tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
      })
      .preInstructions([setPinIx])
      .rpc({ commitment: "confirmed" });

      setTxSignature(txId);
      showTxToast(txId, "Lock NFT");
      setActualIsLocked(true);
      setShowPinModal(null);
      setPinInput("");
      onActionComplete();
    } catch(e: any) {
      console.error(e);
      setError(e.message || "Failed to lock asset");
    } finally {
      setLoading(null);
    }
  };

  const executeUnlock = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    if (pinInput.length !== 4) {
      setError("Please enter your 4-digit PIN to unlock.");
      return;
    }
    
    try {
      setLoading("unlock");
      setError(null);
      
      const p = getSystemPdas(wallet.publicKey);
      const pinHashArray = await hashPin(pinInput);
      
      const txId = await p.program.methods.optOut(pinHashArray).accounts({
        config: p.configPda,
        owner: wallet.publicKey,
        mint: mintPubkey,
        token: p.tokenAccount,
        metadata: p.metadataPda,
        masterEdition: p.masterEditionPda,
        tokenRecord: p.tokenRecordPda,
        delegateRecord: p.delegateRecordPda,
        delegatePda: p.delegatePda,
        tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
        splTokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
        sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
      })
      // The ts client types the optional account explicitly here or allows omissions if declared optional in idl. 
      // But we must pass it carefully.
      .remainingAccounts([
         { pubkey: p.pinHashPda, isSigner: false, isWritable: false }
      ])
      .rpc({ commitment: "confirmed" });

      setTxSignature(txId);
      showTxToast(txId, "Unlock NFT");
      setActualIsLocked(false);
      setShowPinModal(null);
      setPinInput("");
      onActionComplete();
    } catch(e: any) {
      console.error(e);
      setError(e.message || "Failed to unlock asset. Invalid PIN?");
    } finally {
      setLoading(null);
    }
  };

  const executeTransfer = async () => {
    if (!wallet.connected || !wallet.publicKey) return;
    if (!transferAddress) {
      setError("Please enter a destination address.");
      return;
    }
    
    try {
      setLoading("transfer");
      setError(null);
      
      const p = getSystemPdas(wallet.publicKey);
      const umi = getUmi().use(walletAdapterIdentity(wallet));
      const destPubkey = new PublicKey(transferAddress);
      
      const instructions: TransactionInstruction[] = [];
      
      if (isLocked) {
        if (pinInput.length !== 4) {
          setError("4-digit PIN required to unlock prior to transfer.");
          setLoading(null);
          return;
        }
        const pinHashArray = await hashPin(pinInput);
        const optOutIx = await p.program.methods.optOut(pinHashArray).accounts({
          config: p.configPda,
          owner: wallet.publicKey,
          mint: mintPubkey,
          token: p.tokenAccount,
          metadata: p.metadataPda,
          masterEdition: p.masterEditionPda,
          tokenRecord: p.tokenRecordPda,
          delegateRecord: p.delegateRecordPda,
          delegatePda: p.delegatePda,
          tokenMetadataProgram: TOKEN_METADATA_PROGRAM_ID,
          splTokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
          sysvarInstructions: new PublicKey("Sysvar1nstructions1111111111111111111111111"),
        })
        .remainingAccounts([
           { pubkey: p.pinHashPda, isSigner: false, isWritable: false }
        ])
        .instruction();
        
        instructions.push(optOutIx);
      }
      
      const transferBuilder = transferV1(umi, {
        mint: publicKey(mintPubkey.toBase58()),
        authority: umi.identity,
        tokenOwner: umi.identity.publicKey,
        destinationOwner: publicKey(destPubkey.toBase58()),
        tokenStandard: TokenStandard.ProgrammableNonFungible,
      });
      
      const umiIxs = transferBuilder.getInstructions();
      for (const ix of umiIxs) {
        instructions.push(toWeb3JsInstruction(ix));
      }
      
      const transaction = new Transaction().add(...instructions);
      const signature = await wallet.sendTransaction(transaction, connection);
      await connection.confirmTransaction(signature, "confirmed");
      
      setTxSignature(signature);
      showTxToast(signature, "Transfer NFT");
      setShowPinModal(null);
      setPinInput("");
      setTransferAddress("");
      onActionComplete();
    } catch(e: any) {
      console.error(e);
      setError(e.message || "Failed to execute transfer");
    } finally {
      setLoading(null);
    }
  };

  return (
    <div className="glass-panel p-4 rounded-2xl flex flex-col hover:shadow-lg transition-all border border-white/5">
      <div className="aspect-square bg-white/5 rounded-xl overflow-hidden mb-4 relative">
        {nft.content?.links?.image ? (
          <img src={nft.content.links.image} alt={nft.content.metadata.name} className="object-cover w-full h-full" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-white/30 text-sm">No Image</div>
        )}
        {(isDelegatedMetadata || isLocked || actualIsLocked !== null) && (
          <div className="absolute top-2 left-2 flex gap-2">
            {isDelegatedMetadata && (
              <div className="bg-emerald-500/80 text-white text-xs px-2 py-1 rounded-full shadow-lg backdrop-blur-md">
                Delegated
              </div>
            )}
            {actualIsLocked !== null && (
              isLocked ? (
                <div className="bg-brand-500/90 text-white text-xs px-2 py-1 rounded-full shadow-lg backdrop-blur-md flex items-center gap-1">
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0z" clipRule="evenodd" /></svg>
                  Locked
                </div>
              ) : (
                <div className="bg-sky-500/80 text-white text-xs px-2 py-1 rounded-full shadow-lg backdrop-blur-md flex items-center gap-1">
                  <svg className="w-3 h-3" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" /></svg>
                  Unlocked
                </div>
              )
            )}
          </div>
        )}
      </div>
      
      <div className="mb-4">
        <h3 className="text-lg font-bold text-white truncate">{nft.content?.metadata?.name || "Unknown Pass"}</h3>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-white/40 text-xs font-mono break-all">{nft.id.slice(0, 12)}...{nft.id.slice(-12)}</p>
          <button 
            onClick={handleCopy}
            title="Copy Mint Address"
            className="text-white/40 hover:text-white transition-colors p-1 rounded hover:bg-white/10"
          >
            {isCopied ? (
              <svg className="w-3.5 h-3.5 text-emerald-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
            ) : (
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" /></svg>
            )}
          </button>
        </div>
      </div>

      {error && <div className="mb-3 text-red-400 text-xs bg-red-500/10 p-2 rounded-lg break-words">{error}</div>}

      <div className="mt-auto flex flex-col gap-2">
        {!isDelegatedMetadata && (
          <button
            onClick={handleDelegate}
            disabled={!!loading}
            className="w-full py-2 bg-brand-600 hover:bg-brand-500 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50 flex justify-center"
          >
            {loading === "delegate" ? "Delegating..." : "Delegate Metadata"}
          </button>
        )}
        
        {isDelegatedMetadata && (
          <>
            <button
              onClick={() => setShowMetadataParams(!showMetadataParams)}
              disabled={!!loading}
              className="w-full py-2 bg-sky-500/20 hover:bg-sky-500/30 text-sky-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
            >
              Update Metadata
            </button>
            
            {!isLocked ? (
              <button
                onClick={() => setShowPinModal("lock")}
                disabled={!!loading}
                className="w-full py-2 bg-brand-500/20 hover:bg-brand-500/30 text-brand-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading === "lock" ? "Locking..." : "Lock NFT (Set PIN)"}
              </button>
            ) : (
              <button
                onClick={() => setShowPinModal("unlock")}
                disabled={!!loading}
                className="w-full py-2 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {loading === "unlock" ? "Unlocking..." : "Unlock NFT (Enter PIN)"}
              </button>
            )}
            
            <button
              onClick={() => setShowPinModal("transfer")}
              disabled={!!loading}
              className="w-full py-2 bg-orange-500/20 hover:bg-orange-500/30 text-orange-400 rounded-lg text-sm font-medium transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {loading === "transfer" ? "Transferring..." : "Transfer NFT"}
            </button>
          </>
        )}

        {showMetadataParams && isDelegatedMetadata && (
          <div className="mt-3 p-3 bg-black/40 rounded-xl space-y-3 border border-white/5 animate-in slide-in-from-top-2">
            <div>
              <label className="text-xs text-white/50 mb-1 block">New Name</label>
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full bg-white/5 text-white text-sm rounded-lg px-3 py-2 border border-white/10 focus:border-sky-500 outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-white/50 mb-1 block">New JSON URI</label>
              <input
                type="text"
                value={newUri}
                onChange={(e) => setNewUri(e.target.value)}
                className="w-full bg-white/5 text-white text-sm rounded-lg px-3 py-2 border border-white/10 focus:border-sky-500 outline-none"
              />
            </div>
            <button
              onClick={handleUpdateMetadata}
              disabled={!!loading}
              className="w-full py-2 bg-brand-500 hover:bg-brand-400 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
            >
              {loading === "update" ? "Submitting TX..." : "Submit Updates"}
            </button>
          </div>
        )}

        {showPinModal && (
          <div className="mt-3 p-3 bg-black/60 rounded-xl space-y-3 border border-white/10 animate-in slide-in-from-top-2">
            <div className="flex justify-between items-center mb-2">
              <h4 className="text-sm font-bold text-white capitalize">{showPinModal} Asset</h4>
              <button onClick={() => setShowPinModal(null)} className="text-white/50 hover:text-white">✕</button>
            </div>
            
            {(showPinModal === "lock" || (isLocked && showPinModal === "transfer")) && (
              <p className="text-xs text-brand-300">Set a 4-digit PIN. You will need this PIN to unlock or transfer the asset later.</p>
            )}

            {showPinModal === "transfer" && (
              <div>
                <label className="text-xs text-white/50 mb-1 block">Destination Wallet Address</label>
                <input
                  type="text"
                  value={transferAddress}
                  onChange={(e) => setTransferAddress(e.target.value)}
                  placeholder="Enter Solana Address"
                  className="w-full bg-white/5 text-white text-sm rounded-lg px-3 py-2 border border-white/10 focus:border-brand-500 outline-none font-mono"
                />
              </div>
            )}

            {(showPinModal === "lock" || showPinModal === "unlock" || (isLocked && showPinModal === "transfer")) && (
              <div>
                <label className="text-xs text-white/50 mb-1 block">4-Digit PIN</label>
                <input
                  type="password"
                  maxLength={4}
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="****"
                  className="w-full bg-white/5 text-center text-white text-xl tracking-widest rounded-lg px-3 py-2 border border-white/10 focus:border-brand-500 outline-none font-mono"
                />
              </div>
            )}

            <button
              onClick={() => {
                if (showPinModal === "lock") executeLock();
                else if (showPinModal === "unlock") executeUnlock();
                else if (showPinModal === "transfer") executeTransfer();
              }}
              disabled={!!loading || ((showPinModal === "lock" || showPinModal === "unlock" || isLocked) && pinInput.length !== 4)}
              className="w-full py-2 bg-brand-500 hover:bg-brand-400 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
            >
              {loading ? "Processing..." : "Confirm"}
            </button>
          </div>
        )}

        {txSignature && (
          <a
            href={`https://explorer.solana.com/tx/${txSignature}?cluster=devnet`}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 py-2 px-3 bg-white/5 hover:bg-white/10 text-white/70 hover:text-white rounded-lg text-xs font-mono font-medium transition-colors flex items-center justify-between group border border-white/5"
          >
            <span className="truncate mr-2">Tx: {txSignature.slice(0, 8)}...{txSignature.slice(-8)}</span>
            <svg className="w-3.5 h-3.5 opacity-50 group-hover:opacity-100 transition-opacity flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
          </a>
        )}
      </div>
    </div>
  );
}
