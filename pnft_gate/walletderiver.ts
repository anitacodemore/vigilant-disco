import { Keypair } from "@solana/web3.js";
import * as fs from "fs";
import * as path from "path";

const args = process.argv.slice(2);
let jsonPath: string | undefined;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--path" && args[i + 1]) {
    jsonPath = args[i + 1];
    break;
  }
}

if (!jsonPath) {
  console.error("Usage: npx ts-node walletderiver.ts --path <keypair.json>");
  process.exit(1);
}

const resolved = path.resolve(jsonPath);

if (!fs.existsSync(resolved)) {
  console.error(`File not found: ${resolved}`);
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(resolved, "utf-8"));
const keypair = Keypair.fromSecretKey(Uint8Array.from(raw));

console.log(keypair.publicKey.toBase58());
