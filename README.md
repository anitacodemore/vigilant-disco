# Candy Backend

Solana pNFT toolkit for minting, PIN-based locking, metadata management, and a decentralized marketplace. Built with Metaplex Candy Machine v3, custom Anchor programs (`pnft_gate` and `auctionhouse`), and Next.js frontends.

frontend url/ https://vigilant-disco-sepia.vercel.app/
marketplace url/ https://vigilant-disco-1fhz.vercel.app/


## Architecture

```
candy-backend/
  deploy.sh          -- one-command full deployment
  config/            -- deployment config, candy machine settings, allowlists
  scripts/           -- CLI scripts for minting, locking, transferring, etc.
  pnft_gate/         -- Anchor programs (pnft_gate + auctionhouse)
  frontend/          -- Next.js minting + NFT dashboard UI
  marketplace/       -- Next.js marketplace UI (list, buy, cancel)
  assets/            -- NFT images and JSON metadata (26 items + collection)
  wallets/           -- test keypairs (gitignored)
  utils/             -- asset upload utility
```

### Programs

**pnft_gate** -- Lock/unlock pNFTs with a 4-digit PIN (SHA-256 hashed on-chain). Supports delegated metadata updates, admin recovery transfers, and opt-in/opt-out flows using Metaplex Token Metadata delegate and lock instructions.

**auctionhouse** -- On-chain marketplace. Users can list locked pNFTs for sale, buyers purchase and receive the NFT with the lock transferred. Supports listing, buying, and cancellation with escrow.

### Frontends

**frontend** (port 3000) -- Wallet connect, candy machine minting UI with allowlist group support (VIP/WL/sale/public), NFT dashboard showing lock status, lock/unlock/rename actions.

**marketplace** (port 3001) -- Browse listed NFTs, buy with SOL payment, list your own NFTs, cancel listings. Reads on-chain auction house state.

## Prerequisites

- Node.js v18+
- Rust, Solana CLI, and Anchor CLI
- A funded Solana devnet keypair at `config/guideSecret.json`
- A Helius RPC API key from https://www.helius.dev (free tier works)

## Quick Start (Full Deploy)

1. Install dependencies:

```bash
npm install
cd frontend && npm install && cd ..
cd marketplace && npm install && cd ..
cd pnft_gate && yarn install && cd ..
```

2. Set up env files:

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env.local
```

Edit `.env` with your Helius API key.

3. Generate a keypair (skip if you already have one):

```bash
npx tsx wallet/keypair.ts
solana airdrop 2 $(solana-keygen pubkey config/guideSecret.json) --url devnet
```

4. Deploy everything:

```bash
bash deploy.sh
```

This single command runs the full pipeline:

- Uploads NFT assets to Irys
- Creates the collection NFT
- Generates Merkle allowlists
- Creates and loads the candy machine
- Builds and deploys both Anchor programs
- Initializes on-chain configs
- Syncs all deployed addresses to `.env` and `frontend/.env.local`

5. Start the apps:

```bash
cd frontend && npm run dev     # port 3000
cd marketplace && npm run dev  # port 3001
```

## Manual Deployment (Step by Step)

If you prefer to run each step individually:

```bash
# 1. Upload assets
npx tsx utils/upload.ts

# 2. Create collection NFT
npx tsx scripts/createcollection/create.ts

# 3. Generate allowlists
npx tsx scripts/allowlist/generate.ts

# 4. Create candy machine
npx tsx scripts/candymachine/create.ts

# 5. Load items
npx tsx scripts/candymachine/loaditems.ts

# 6. Build and deploy programs
cd pnft_gate && anchor build && anchor deploy --provider.cluster devnet --provider.wallet ../config/guideSecret.json && cd ..

# 7. Initialize pnft_gate
npx tsx scripts/init_program.ts

# 8. Initialize auction house
npx tsx scripts/auctionhouse/init_auctionhouse.ts

# 9. Update frontend/.env.local with the deployed addresses
```

## Script Reference

### Minting

```bash
npx tsx scripts/mintcollection/mint.ts
```

### Lock / Unlock (PIN-based)

```bash
npx tsx scripts/lock/lockpnfts.ts --mintaddress <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR>
npx tsx scripts/unlock/unlockpnfts.ts --mint <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR>
```

### Transfer

```bash
# Owner transfer (requires PIN)
npx tsx scripts/transfer/transferwithpin.ts --mint <MINT> --pin <PIN> --keypair <OWNER_KEYPAIR> --to <DEST>

# Admin recovery transfer (bypasses PIN)
npx tsx scripts/transfer/transferbyauthority.ts --mint <MINT> --from <CURRENT_OWNER> --to <DEST>
```

### Update Metadata

```bash
# As admin (direct authority)
npx tsx scripts/metadata/updatemetadata.ts --mint <MINT> --name "New Name"

# As holder (delegated authority)
npx tsx scripts/metadata/updatemetadata.ts --mint <MINT> --keypair <HOLDER_KEYPAIR> --name "New Name"

# Transfer update authority to program PDA (enables holder updates)
npx tsx scripts/metadata/transferauthority.ts --mint <MINT>
```

### Marketplace (Auction House)

```bash
npx tsx scripts/auctionhouse/list_nft.ts --mint <MINT> --price <SOL>
npx tsx scripts/auctionhouse/buy_nft.ts --mint <MINT> --seller <SELLER>
npx tsx scripts/auctionhouse/cancel_listing.ts --mint <MINT>
```

### Update Guards

```bash
npx tsx scripts/updateguards/updateconfig.ts
npx tsx scripts/updateguards/updateguards.ts
npx tsx scripts/updateguards/updateguards.ts --group vip --price 0.1
```

### Query

```bash
npx tsx scripts/getpnfts/nftgetter.ts --candymachineid <ID>
npx tsx scripts/state/getstate.ts --mint <MINT>
```

## Config Files

| File                             | Purpose                               |
| -------------------------------- | ------------------------------------- |
| `.env`                           | RPC URLs and program IDs (gitignored) |
| `frontend/.env.local`            | Frontend env vars (gitignored)        |
| `config/guideSecret.json`        | Admin wallet keypair (gitignored)     |
| `config/collectionconfig.json`   | Collection mint and candy machine ID  |
| `config/candyMachineConfig.json` | Guard groups, prices, dates, limits   |
| `config/allowlistGroups.json`    | Generated Merkle roots per group      |
| `config/groupAllowlists.json`    | Wallet addresses per allowlist group  |
| `config/cache.json`              | Uploaded asset URIs from Irys         |
