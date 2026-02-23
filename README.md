# Candy Backend

pNFT minting, locking (PIN-based), transfer, and metadata management on Solana Devnet.

## Prerequisites

- Node.js v18+
- Rust + Solana CLI + Anchor CLI
- A Solana keypair at `config/guideSecret.json` (admin wallet)

## Setup

```bash
npm install
```

## Workflow (from scratch)

### 0. Upload Assets

```bash
npx tsx utils/upload.ts
```

Uploads images and JSON metadata files to decentralized storage (e.g. irys or NFT.storage) to prepare Candy Machine assets.

### 1. Create Collection

```bash
npx tsx scripts/createcollection/create.ts
```

Creates the collection NFT. Saves the mint to `config/collectionconfig.json`.

### 2. Generate Allowlists

Add wallet JSON files to `walletlist/` then configure groups in `config/groupAllowlists.json`:

```bash
npx tsx scripts/allowlist/generate.ts
```

Generates merkle roots and saves to `config/allowlistGroups.json`.

### 3. Create Candy Machine

```bash
npx tsx scripts/candymachine/create.ts
```

Creates the candy machine with guard groups from `config/candyMachineConfig.json`.

### 4. Load Items

```bash
npx tsx scripts/candymachine/loaditems.ts
```

Uploads assets from `assets/` to the candy machine.

### 5. Deploy pNFT Gate Program

```bash
cd pnft_gate
anchor build
solana program deploy target/deploy/pnft_gate.so --keypair ../config/guideSecret.json --url devnet
cd ..
```

### 6. Initialize Program Config

```bash
npx tsx scripts/init_program.ts
```

One-time setup — creates the on-chain config PDA.

### 7. Mint pNFTs

```bash
npx tsx scripts/mintcollection/mint.ts
```

## Scripts

### Lock / Unlock (PIN-based)

```bash
# Lock an NFT with a PIN
npx tsx scripts/lock/lockpnfts.ts --mintaddress <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR>

# Unlock an NFT with PIN
npx tsx scripts/unlock/unlockpnfts.ts --mint <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR>
```

### Check State

```bash
npx tsx scripts/state/getstate.ts --mint <MINT>
```

Shows owner, lock state, and delegate info.

### Transfer with PIN

Owner transfers their NFT to a new wallet (requires correct PIN). Auto re-locks if transfer fails.

```bash
npx tsx scripts/transfer/transferwithpin.ts --mint <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR> --to <DEST_PUBKEY>
```

### Admin Recovery Transfer

Admin recovers a locked NFT when the owner forgets their PIN. Only works on locked/delegated NFTs.

```bash
npx tsx scripts/transfer/transferbyauthority.ts --mint <MINT> --from <CURRENT_OWNER> --to <DEST_PUBKEY>
```

### Update Metadata

Works for both admin (direct authority) and holder (delegated authority).

```bash
# As admin
npx tsx scripts/metadata/updatemetadata.ts --mint <MINT> --name "New Name"

# As holder
npx tsx scripts/metadata/updatemetadata.ts --mint <MINT> --keypair <HOLDER_KEYPAIR> --name "New Name"
```

To enable holder updates, transfer update authority to the program PDA:

```bash
npx tsx scripts/metadata/transferauthority.ts --mint <MINT>
```

### Update Guards

```bash
# Sync merkle roots into config
npx tsx scripts/updateguards/updateconfig.ts

# Push guards on-chain (with optional overrides)
npx tsx scripts/updateguards/updateguards.ts
npx tsx scripts/updateguards/updateguards.ts --group vip --price 0.1
npx tsx scripts/updateguards/updateguards.ts --group wl --start "2026-03-01T00:00:00Z" --limit 10
```

### Query Minted NFTs

```bash
npx tsx scripts/getpnfts/nftgetter.ts --candymachineid <CANDY_MACHINE_ID>
```

## Config Files

| File                             | Purpose                              |
| -------------------------------- | ------------------------------------ |
| `config/guideSecret.json`        | Admin wallet keypair                 |
| `config/collectionconfig.json`   | Collection mint + candy machine ID   |
| `config/candyMachineConfig.json` | Guard groups (prices, dates, limits) |
| `config/allowlistGroups.json`    | Merkle roots per group               |
| `config/groupAllowlists.json`    | Wallet lists per group               |
| `config/mintedNfts.json`         | Minted NFT addresses                 |

## Program ID

```
DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8
```
