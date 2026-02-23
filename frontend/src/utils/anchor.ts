import { AnchorProvider, Program } from "@coral-xyz/anchor";
import { Connection, PublicKey } from "@solana/web3.js";
import pnftGateIdl from "../idl/pnft_gate.json";

export const PROGRAM_ID = new PublicKey(process.env.NEXT_PUBLIC_PNFT_GATE_PROGRAM_ID || "DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8");
export const TOKEN_METADATA_PROGRAM_ID = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");

// Ensure the IDL is typed correctly
export const IDL = pnftGateIdl as any;

/**
 * Helper to get the Anchor Program instance
 */
export const getProgram = (connection: Connection, wallet: any) => {
  const provider = new AnchorProvider(connection, wallet, {
    commitment: "confirmed",
  });
  return new Program(IDL, provider);
};
