#!/bin/bash
set -e

# ──────────────────────────────────────────────
#  deploy.sh -- Full deployment pipeline
#  Uploads assets, creates collection + candy machine,
#  builds and deploys Anchor programs, initializes
#  on-chain config, and syncs IDs to env files.
# ──────────────────────────────────────────────

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
WALLET="$ROOT_DIR/config/guideSecret.json"
CLUSTER="devnet"
ANCHOR_DIR="$ROOT_DIR/pnft_gate"
PNFT_KEYPAIR="$ANCHOR_DIR/target/deploy/pnft_gate-keypair.json"
AH_KEYPAIR="$ANCHOR_DIR/target/deploy/auctionhouse-keypair.json"
LIB_RS="$ANCHOR_DIR/programs/pnft_gate/src/lib.rs"
AH_LIB_RS="$ANCHOR_DIR/programs/auctionhouse/src/lib.rs"
ANCHOR_TOML="$ANCHOR_DIR/Anchor.toml"

echo "============================================"
echo "  Candy Backend -- Full Deploy to $CLUSTER"
echo "============================================"

# ── Preflight ──────────────────────────────────
if [ ! -f "$WALLET" ]; then
  echo ""
  echo "  Admin keypair not found at $WALLET"
  echo "  Generate one with: npx tsx wallet/keypair.ts"
  exit 1
fi

PAYER_ADDR=$(solana-keygen pubkey "$WALLET")
echo ""
echo "  Admin wallet: $PAYER_ADDR"

# ── Step 1: Check balance ─────────────────────
echo ""
echo "[1/14] Checking wallet balance..."
BALANCE=$(solana balance --keypair "$WALLET" --url $CLUSTER | awk '{print $1}')
echo "  Balance: ${BALANCE} SOL"

NEEDED=5
if (( $(echo "$BALANCE < $NEEDED" | bc -l) )); then
  echo "  Balance may be too low (~${NEEDED} SOL needed)."
  echo "  Attempting airdrop..."
  solana airdrop 2 --keypair "$WALLET" --url $CLUSTER 2>/dev/null || true
  sleep 2
  solana airdrop 2 --keypair "$WALLET" --url $CLUSTER 2>/dev/null || true
  BALANCE=$(solana balance --keypair "$WALLET" --url $CLUSTER | awk '{print $1}')
  echo "  New balance: ${BALANCE} SOL"
fi

# ── Step 2: Upload assets ─────────────────────
echo ""
echo "[2/14] Uploading assets to Irys..."
cd "$ROOT_DIR"
npx tsx utils/upload.ts

# ── Step 3: Create collection NFT ─────────────
echo ""
echo "[3/14] Creating collection NFT..."
npx tsx scripts/createcollection/create.ts

# ── Step 4: Update timestamps (10-day window) ─
echo ""
echo "[4/14] Setting guard timestamps (start: now, end: +10 days)..."
npx tsx scripts/allowlist/updatetimestamp.ts

# ── Step 5: Generate allowlists ───────────────
echo ""
echo "[5/14] Generating allowlists..."
npx tsx scripts/allowlist/generate.ts

# ── Step 6: Sync merkle roots to config ───────
echo ""
echo "[6/14] Syncing merkle roots to candy machine config..."
npx tsx scripts/updateguards/updateconfig.ts

# ── Step 7: Create candy machine ──────────────
echo ""
echo "[7/14] Creating candy machine..."
npx tsx scripts/candymachine/create.ts

# ── Step 8: Load items ────────────────────────
echo ""
echo "[8/14] Loading items into candy machine..."
echo "  Waiting 20s for RPC sync..."
sleep 20
npx tsx scripts/candymachine/loaditems.ts

# ── Step 9: Update guards on-chain ────────────
echo ""
echo "[9/14] Pushing guards on-chain (allowlists + dates + prices)..."
npx tsx scripts/updateguards/updateguards.ts

# ── Step 10: Build Anchor programs ────────────
echo ""
echo "[10/14] Building Anchor programs..."
cd "$ANCHOR_DIR"
anchor build
echo "  Build complete"

# ── Step 11: Deploy programs ──────────────────
echo ""
echo "[11/14] Deploying programs to $CLUSTER..."

PNFT_GATE_ID=$(solana-keygen pubkey "$PNFT_KEYPAIR")
AH_ID=$(solana-keygen pubkey "$AH_KEYPAIR")
echo "  pnft_gate:    $PNFT_GATE_ID"
echo "  auctionhouse: $AH_ID"

# Deploy each program individually for reliability
echo "  Deploying pnft_gate..."
solana program deploy "$ANCHOR_DIR/target/deploy/pnft_gate.so" \
  --keypair "$WALLET" --url $CLUSTER \
  --program-id "$PNFT_KEYPAIR"
echo "  pnft_gate deployed"

echo "  Deploying auctionhouse..."
solana program deploy "$ANCHOR_DIR/target/deploy/auctionhouse.so" \
  --keypair "$WALLET" --url $CLUSTER \
  --program-id "$AH_KEYPAIR"
echo "  auctionhouse deployed"

# Upload IDLs
echo "  Uploading IDLs..."
anchor idl upgrade --filepath "$ANCHOR_DIR/target/idl/pnft_gate.json" \
  --provider.cluster $CLUSTER --provider.wallet "$WALLET" "$PNFT_GATE_ID" 2>/dev/null || \
  anchor idl init --filepath "$ANCHOR_DIR/target/idl/pnft_gate.json" \
  --provider.cluster $CLUSTER --provider.wallet "$WALLET" "$PNFT_GATE_ID" 2>/dev/null || true

anchor idl upgrade --filepath "$ANCHOR_DIR/target/idl/auctionhouse.json" \
  --provider.cluster $CLUSTER --provider.wallet "$WALLET" "$AH_ID" 2>/dev/null || \
  anchor idl init --filepath "$ANCHOR_DIR/target/idl/auctionhouse.json" \
  --provider.cluster $CLUSTER --provider.wallet "$WALLET" "$AH_ID" 2>/dev/null || true

echo "  Programs deployed"

# ── Step 12: Sync program IDs ─────────────────
echo ""
echo "[12/14] Syncing program IDs across project..."

COLLECTION_MINT=$(python3 -c "import json; d=json.load(open('$ROOT_DIR/config/collectionconfig.json')); print(d.get('collectionNftMint',''))" 2>/dev/null || echo "")
CANDY_MACHINE_ID=$(python3 -c "import json; d=json.load(open('$ROOT_DIR/config/collectionconfig.json')); print(d.get('candyMachineId',''))" 2>/dev/null || echo "")

# Read existing Helius key from .env
HELIUS_URL=$(grep "^HELIUS_RPC_URL=" "$ROOT_DIR/.env" 2>/dev/null | cut -d= -f2- || echo "")

# Update root .env
cat > "$ROOT_DIR/.env" << EOF
# Solana RPC endpoints
HELIUS_RPC_URL=$HELIUS_URL
SOLANA_RPC_URL=https://api.devnet.solana.com

# Deployed program addresses
PNFT_GATE_PROGRAM_ID=$PNFT_GATE_ID
AUCTIONHOUSE_PROGRAM_ID=$AH_ID
EOF
echo "  Updated .env"

# Update frontend .env.local
cat > "$ROOT_DIR/frontend/.env.local" << EOF
NEXT_PUBLIC_CANDY_MACHINE_ID=$CANDY_MACHINE_ID
NEXT_PUBLIC_COLLECTION_MINT=$COLLECTION_MINT
NEXT_PUBLIC_PNFT_GATE_PROGRAM_ID=$PNFT_GATE_ID
NEXT_PUBLIC_HELIUS_RPC_URL=$HELIUS_URL
NEXT_PUBLIC_AUCTIONHOUSE_PROGRAM_ID=$AH_ID
EOF
echo "  Updated frontend/.env.local"

# Update marketplace .env.local
cat > "$ROOT_DIR/marketplace/.env.local" << EOF
NEXT_PUBLIC_AUCTIONHOUSE_PROGRAM_ID=$AH_ID
NEXT_PUBLIC_PNFT_GATE_PROGRAM_ID=$PNFT_GATE_ID
NEXT_PUBLIC_COLLECTION_MINT=$COLLECTION_MINT
NEXT_PUBLIC_HELIUS_RPC_URL=$HELIUS_URL
NEXT_PUBLIC_RPC_ENDPOINT=https://api.devnet.solana.com
EOF
echo "  Updated marketplace/.env.local"

# Update Anchor.toml
sed -i '' "s/pnft_gate = \"[^\"]*\"/pnft_gate = \"$PNFT_GATE_ID\"/" "$ANCHOR_TOML"
sed -i '' "s/auctionhouse = \"[^\"]*\"/auctionhouse = \"$AH_ID\"/" "$ANCHOR_TOML"
echo "  Updated Anchor.toml"

# Update lib.rs files
sed -i '' "s/declare_id!(\"[^\"]*\")/declare_id!(\"$PNFT_GATE_ID\")/" "$LIB_RS"
sed -i '' "s/declare_id!(\"[^\"]*\")/declare_id!(\"$AH_ID\")/" "$AH_LIB_RS"
echo "  Updated lib.rs files"

# ── Step 13: Initialize pnft_gate ─────────────
echo ""
echo "[13/14] Initializing pnft_gate (init or update admin)..."
cd "$ROOT_DIR"
npx tsx scripts/init_program.ts

# ── Step 14: Initialize auction house ─────────
echo ""
echo "[14/14] Initializing auction house marketplace..."
npx tsx scripts/auctionhouse/init_auctionhouse.ts

# ── Summary ───────────────────────────────────
echo ""
echo "============================================"
echo "  Deployment Complete"
echo "============================================"
echo ""
echo "  Cluster:        $CLUSTER"
echo "  Admin:          $PAYER_ADDR"
echo "  pnft_gate:      $PNFT_GATE_ID"
echo "  auctionhouse:   $AH_ID"
echo "  Collection:     $COLLECTION_MINT"
echo "  Candy Machine:  $CANDY_MACHINE_ID"
echo ""
echo "  Frontend env:   frontend/.env.local"
echo "  Marketplace env: marketplace/.env.local"
echo "  Backend env:    .env"
echo ""
echo "  Guards:         All groups open for 10 days"
echo ""
echo "  Run the apps:"
echo "    cd frontend && npm run dev"
echo "    cd marketplace && npm run dev"
echo ""
echo "  Explorer links:"
echo "    https://explorer.solana.com/address/${PNFT_GATE_ID}?cluster=${CLUSTER}"
echo "    https://explorer.solana.com/address/${AH_ID}?cluster=${CLUSTER}"
echo "============================================"
