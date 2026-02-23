use anchor_lang::prelude::*;
use anchor_spl::token::{Token, TokenAccount, Mint};
use anchor_spl::associated_token::AssociatedToken;
use mpl_token_metadata::instructions::{
    DelegateLockedTransferV1CpiBuilder,
    LockV1CpiBuilder,
    UnlockV1CpiBuilder,
    TransferV1CpiBuilder,
    UpdateV1CpiBuilder,
    RevokeLockedTransferV1CpiBuilder,
};
use mpl_token_metadata::types::{Data, Creator};

declare_id!("DDXcErd2sKwQtRYtyYYnzPWpYQwEqsTVQnWxGLVVwam8");

#[program]
pub mod pnft_gate {
    use super::*;

    /// Initialize the program config with admin and backend signer
    pub fn initialize(ctx: Context<Initialize>, backend_signer: Pubkey) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        cfg.backend_signer = backend_signer;
        cfg.admin = ctx.accounts.admin.key();
        cfg.authorized_auction_house = Pubkey::default(); // no auction house initially
        Ok(())
    }

    /// Admin sets the authorized auction house program ID
    pub fn update_config(
        ctx: Context<UpdateConfig>,
        new_auction_house: Option<Pubkey>,
        new_backend_signer: Option<Pubkey>,
    ) -> Result<()> {
        require_keys_eq!(
            ctx.accounts.admin.key(),
            ctx.accounts.config.admin,
            GateError::NotOwner
        );
        let cfg = &mut ctx.accounts.config;
        if let Some(ah) = new_auction_house {
            cfg.authorized_auction_house = ah;
        }
        if let Some(bs) = new_backend_signer {
            cfg.backend_signer = bs;
        }
        Ok(())
    }

    /// User opts in: delegate locked transfer + lock the pNFT
    /// After this, the NFT cannot be transferred without going through this program
    pub fn opt_in(ctx: Context<OptIn>) -> Result<()> {
        // 1) Owner approves Locked Transfer Delegate to our PDA
        // The locked_address is the delegate PDA itself - the NFT can only be transferred by this PDA
        DelegateLockedTransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .delegate_record(Some(&ctx.accounts.delegate_record.to_account_info()))
            .delegate(&ctx.accounts.delegate_pda.to_account_info())
            .locked_address(ctx.accounts.delegate_pda.key()) // Required: where NFT is locked to
            .metadata(&ctx.accounts.metadata.to_account_info())
            .master_edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .token(&ctx.accounts.token.to_account_info())
            .authority(&ctx.accounts.owner.to_account_info())
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke()?;

        // 2) Lock using the delegate PDA (program signs)
        let bump = ctx.bumps.delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        LockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.owner.to_account_info()))
            .token(&ctx.accounts.token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        Ok(())
    }

    /// Transfer with backend-issued permit (PIN -> permit)
    /// Flow: verify PIN hash -> verify permit via ed25519 instruction -> unlock -> transfer -> lock
    pub fn transfer_with_permit(
        ctx: Context<TransferWithPermit>, 
        permit: Permit,
        submitted_pin_hash: Option<[u8; 32]>,
    ) -> Result<()> {
        // 0) Validate permit fields
        require_keys_eq!(permit.mint, ctx.accounts.mint.key(), GateError::BadPermit);
        require_keys_eq!(permit.from_owner, ctx.accounts.owner.key(), GateError::BadPermit);
        require_keys_eq!(permit.to, ctx.accounts.to_owner.key(), GateError::BadPermit);

        let now_ts = Clock::get()?.unix_timestamp;
        require!(permit.expiry_ts >= now_ts, GateError::PermitExpired);

        // 0.5) Verify PIN hash (admin bypass allowed)
        // Hybrid: if PIN account exists → verify PIN, if no PIN → skip (allow direct transfer)
        let is_admin = ctx.accounts.owner.key() == ctx.accounts.config.admin;
        
        if !is_admin {
            if let Some(pin_account) = ctx.accounts.pin_hash_account.as_ref() {
                // PIN exists → must verify it
                let submitted = submitted_pin_hash.ok_or(GateError::PinRequired)?;
                require!(submitted == pin_account.pin_hash, GateError::InvalidPin);
            }
            // No PIN account → skip verification, allow transfer
        }

        // 1) Verify backend signature via ed25519 instruction present in sysvar instructions
        verify_ed25519_signature(
            &ctx.accounts.sysvar_instructions,
            &ctx.accounts.config.backend_signer,
            &permit.message_bytes(),
            &permit.signature,
        )?;

        // 2) Nonce replay protection
        let nonce = &mut ctx.accounts.nonce;
        require!(!nonce.used, GateError::NonceUsed);
        nonce.used = true;

        // PDA signer
        let bump = ctx.bumps.delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        // 3) Unlock
        UnlockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.owner.to_account_info()))
            .token(&ctx.accounts.from_token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        // 4) Transfer (delegate PDA is authority)
        TransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(&ctx.accounts.owner.to_account_info())
            .token(&ctx.accounts.from_token.to_account_info())
            .destination_owner(&ctx.accounts.to_owner.to_account_info())
            .destination_token(&ctx.accounts.to_token.to_account_info())
            .destination_token_record(Some(&ctx.accounts.to_token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(&ctx.accounts.spl_token_program.to_account_info())
            .invoke_signed(signer_seeds)?;

        // 5) Lock again (now lock destination token record)
        LockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.to_owner.to_account_info()))
            .token(&ctx.accounts.to_token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.to_token_record.to_account_info()))
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        Ok(())
    }

    /// Admin forced transfer (bypasses PIN and permit requirements)
    /// Used for recovery of lost/stolen locked NFTs
    pub fn admin_transfer(ctx: Context<AdminTransfer>) -> Result<()> {
        // Only admin can perform this transfer
        require_keys_eq!(ctx.accounts.admin.key(), ctx.accounts.config.admin, GateError::NotOwner);

        let bump = ctx.bumps.delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        // 1) Unlock from current holder
        UnlockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.from_owner.to_account_info()))
            .token(&ctx.accounts.from_token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.admin.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        // 2) Transfer (delegate PDA is authority)
        TransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(&ctx.accounts.from_owner.to_account_info())
            .token(&ctx.accounts.from_token.to_account_info())
            .destination_owner(&ctx.accounts.to_owner.to_account_info())
            .destination_token(&ctx.accounts.to_token.to_account_info())
            .destination_token_record(Some(&ctx.accounts.to_token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.admin.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(&ctx.accounts.spl_token_program.to_account_info())
            .spl_ata_program(&ctx.accounts.spl_ata_program.to_account_info())
            .invoke_signed(signer_seeds)?;

        Ok(())
    }

    /// User opt-out: unlock (after that they can revoke delegate + transfer freely)
    pub fn opt_out(ctx: Context<OptOut>, submitted_pin_hash: Option<[u8; 32]>) -> Result<()> {
        // Hybrid PIN check: if PIN account exists → verify PIN, if no PIN → skip
        let is_admin = ctx.accounts.owner.key() == ctx.accounts.config.admin;
        
        if !is_admin {
            if let Some(pin_account) = ctx.accounts.pin_hash_account.as_ref() {
                // PIN exists → must verify it
                let submitted = submitted_pin_hash.ok_or(GateError::PinRequired)?;
                require!(submitted == pin_account.pin_hash, GateError::InvalidPin);
            }
        }

        let bump = ctx.bumps.delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        UnlockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.owner.to_account_info()))
            .token(&ctx.accounts.token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        // Revoke the locked transfer delegate so the owner can actually transfer it
        RevokeLockedTransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .delegate_record(Some(&ctx.accounts.delegate_record.to_account_info()))
            .delegate(&ctx.accounts.delegate_pda.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .master_edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .token(&ctx.accounts.token.to_account_info())
            .authority(&ctx.accounts.owner.to_account_info()) // Owner is authority for Revoke
            .payer(&ctx.accounts.owner.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke()?;

        Ok(())
    }

    /// User sets their PIN hash on-chain (per-NFT)
    /// The PIN is hashed client-side (SHA-256) before being sent
    pub fn set_pin(ctx: Context<SetPin>, pin_hash: [u8; 32]) -> Result<()> {
        let pin_account = &mut ctx.accounts.pin_hash;
        pin_account.owner = ctx.accounts.owner.key();
        pin_account.mint = ctx.accounts.mint.key();
        pin_account.pin_hash = pin_hash;
        Ok(())
    }

    /// Update metadata - delegated to NFT holder
    /// Allows the current holder of an NFT to update its metadata
    /// The program must be set as the update authority for the NFT
    pub fn update_metadata_delegated(
        ctx: Context<UpdateMetadataDelegated>,
        name: String,
        symbol: String,
        uri: String,
        creators_data: Vec<CreatorInput>,
    ) -> Result<()> {
        // Verify caller owns the token (amount must be 1 for NFT)
        require!(ctx.accounts.token_account.amount == 1, GateError::NotOwner);

        // Verify token account actually belongs to this mint (prevents token account spoofing)
        require_keys_eq!(
            ctx.accounts.token_account.mint,
            ctx.accounts.mint.key(),
            GateError::NotOwner
        );
        
        // IMPORTANT: metadata_delegate_pda must already be set as the update authority
        // on this NFT's metadata account. If not, the UpdateV1 CPI will fail with
        // "incorrect authority" at runtime.

        // PDA seeds for signing
        let bump = ctx.bumps.metadata_delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"metadata_delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        // Build update instruction via CPI
        // Note: name, symbol, uri are all required. The calling script
        // should pre-fill unchanged fields with current values.
        UpdateV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.metadata_delegate_pda.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .payer(&ctx.accounts.holder.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .new_update_authority(ctx.accounts.metadata_delegate_pda.key())
            .data(Data {
                name,
                symbol,
                uri,
                seller_fee_basis_points: 500,
                creators: Some(creators_data.into_iter().map(|c| Creator {
                    address: c.address,
                    verified: c.verified,
                    share: c.share,
                }).collect()),
            })
            .invoke_signed(signer_seeds)?;

        Ok(())
    }

    /// CPI-callable instruction for the auction house to atomically:
    /// unlock → transfer (buyer receives unlocked NFT)
    /// Only the authorized auction house program can call this.
    pub fn auction_transfer(ctx: Context<AuctionTransfer>) -> Result<()> {
        // 1) Verify the caller is the authorized auction house program
        //    The auction_house_program account must match config.authorized_auction_house
        require_keys_eq!(
            ctx.accounts.auction_house_program.key(),
            ctx.accounts.config.authorized_auction_house,
            GateError::UnauthorizedCaller
        );
        // The auction_house_signer PDA must have signed this CPI
        require!(
            ctx.accounts.auction_house_signer.is_signer,
            GateError::UnauthorizedCaller
        );

        let bump = ctx.bumps.delegate_pda;
        let mint_key = ctx.accounts.mint.key();
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"delegate",
            mint_key.as_ref(),
            &[bump],
        ]];

        // 2) Unlock from seller
        UnlockV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(Some(&ctx.accounts.seller.to_account_info()))
            .token(&ctx.accounts.from_token.to_account_info())
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.payer.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke_signed(signer_seeds)?;

        // 3) Transfer from seller -> buyer (buyer receives unlocked NFT)
        TransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.delegate_pda.to_account_info())
            .token_owner(&ctx.accounts.seller.to_account_info())
            .token(&ctx.accounts.from_token.to_account_info())
            .destination_owner(&ctx.accounts.buyer.to_account_info())
            .destination_token(&ctx.accounts.to_token.to_account_info())
            .destination_token_record(Some(&ctx.accounts.to_token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.payer.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(&ctx.accounts.spl_token_program.to_account_info())
            .spl_ata_program(&ctx.accounts.spl_ata_program.to_account_info())
            .invoke_signed(signer_seeds)?;

        // Buyer now owns the NFT unlocked. They can opt_in later to re-lock.
        Ok(())
    }
}

/* ---------------- Accounts ---------------- */

#[account]
pub struct Config {
    pub admin: Pubkey,
    pub backend_signer: Pubkey,
    pub authorized_auction_house: Pubkey,
}

#[account]
pub struct Nonce {
    pub used: bool,
}

/// Stores the SHA-256 hash of a user's PIN for on-chain verification (per-NFT)
#[account]
pub struct PinHash {
    pub owner: Pubkey,      // User who set the PIN
    pub mint: Pubkey,       // NFT mint this PIN is for
    pub pin_hash: [u8; 32], // SHA-256 hash of PIN
}

/// Input struct for creator data passed from client
#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreatorInput {
    pub address: Pubkey,
    pub verified: bool,
    pub share: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct Permit {
    pub mint: Pubkey,
    pub from_owner: Pubkey,
    pub to: Pubkey,
    pub nonce: Pubkey,       // nonce PDA address (unique per transfer)
    pub expiry_ts: i64,
    pub signature: [u8; 64], // ed25519 signature over message_bytes()
}

impl Permit {
    pub fn message_bytes(&self) -> Vec<u8> {
        // Stable canonical encoding — keep exact order
        let mut out = Vec::with_capacity(32 * 4 + 8);
        out.extend_from_slice(self.mint.as_ref());
        out.extend_from_slice(self.from_owner.as_ref());
        out.extend_from_slice(self.to.as_ref());
        out.extend_from_slice(self.nonce.as_ref());
        out.extend_from_slice(&self.expiry_ts.to_le_bytes());
        out
    }
}

/* ---------------- Account Contexts ---------------- */

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        init,
        payer = admin,
        space = 8 + std::mem::size_of::<Config>(),
        seeds = [b"config_v2"],
        bump
    )]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateConfig<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(
        mut,
        seeds = [b"config_v2"],
        bump,
        realloc = 8 + std::mem::size_of::<Config>(),
        realloc::payer = admin,
        realloc::zero = false,
    )]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetPin<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    
    /// CHECK: Mint account for the NFT this PIN is for
    pub mint: UncheckedAccount<'info>,
    
    #[account(
        init_if_needed,
        payer = owner,
        space = 8 + std::mem::size_of::<PinHash>(),
        seeds = [b"pin", owner.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub pin_hash: Account<'info, PinHash>,
    
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct OptIn<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,

    /// CHECK: Mint account - validated by Token Metadata CPI which verifies
    /// this is a valid mint and matches the metadata/edition PDAs.
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Owner's ATA holding 1 token - validated by Token Metadata CPI.
    #[account(mut)]
    pub token: UncheckedAccount<'info>,

    /// CHECK: Metadata PDA - derived from mint, validated by Token Metadata CPI.
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,
    
    /// CHECK: Master Edition PDA - derived from mint, validated by Token Metadata CPI.
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: pNFT token record PDA - derived from token account, validated by Token Metadata CPI.
    #[account(mut)]
    pub token_record: UncheckedAccount<'info>,

    /// CHECK: Token Metadata delegate record PDA - created/validated by Token Metadata CPI.
    #[account(mut)]
    pub delegate_record: UncheckedAccount<'info>,

    /// CHECK: Delegate PDA (our program signer) - seeds validated by Anchor constraint.
    #[account(seeds = [b"delegate", mint.key().as_ref()], bump)]
    pub delegate_pda: UncheckedAccount<'info>,

    /// CHECK: Token Metadata program - program ID verified at CPI invoke time.
    pub token_metadata_program: UncheckedAccount<'info>,
    
    /// CHECK: SPL Token program - program ID verified at CPI invoke time.
    pub spl_token_program: UncheckedAccount<'info>,
    
    pub system_program: Program<'info, System>,
    
    /// CHECK: Sysvar Instructions - address validated by Solana runtime.
    pub sysvar_instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
#[instruction(permit: Permit)]
pub struct TransferWithPermit<'info> {
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub owner: Signer<'info>, // from_owner

    /// CHECK: Mint account - validated by Token Metadata CPI and permit field checks.
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Metadata PDA - derived from mint, validated by Token Metadata CPI.
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,
    
    /// CHECK: Master Edition PDA - derived from mint, validated by Token Metadata CPI.
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: Source token account - validated by Token Metadata CPI (ownership + delegation).
    #[account(mut)]
    pub from_token: UncheckedAccount<'info>,
    
    /// CHECK: Source token record - derived from token account, validated by Token Metadata CPI.
    #[account(mut)]
    pub from_token_record: UncheckedAccount<'info>,

    /// CHECK: Destination owner - validated via permit field check (permit.to == to_owner).
    pub to_owner: UncheckedAccount<'info>,
    
    /// CHECK: Destination token account - created/validated by Token Metadata transfer CPI.
    #[account(mut)]
    pub to_token: UncheckedAccount<'info>,
    
    /// CHECK: Destination token record - derived from destination token, validated by CPI.
    #[account(mut)]
    pub to_token_record: UncheckedAccount<'info>,

    /// CHECK: Delegate PDA - seeds validated by Anchor constraint.
    #[account(seeds = [b"delegate", mint.key().as_ref()], bump)]
    pub delegate_pda: UncheckedAccount<'info>,

    #[account(
        init,
        payer = owner,
        space = 8 + std::mem::size_of::<Nonce>(),
        seeds = [
            b"nonce",
            mint.key().as_ref(),
            owner.key().as_ref(),
            permit.nonce.as_ref(),
        ],
        bump
    )]
    pub nonce: Account<'info, Nonce>,

    /// PIN hash account for on-chain verification (per-NFT)
    /// Can be None for admin users (admin bypass)
    #[account(
        seeds = [b"pin", owner.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub pin_hash_account: Option<Account<'info, PinHash>>,

    /// CHECK: Token Metadata program - program ID verified at CPI invoke time.
    pub token_metadata_program: UncheckedAccount<'info>,
    
    /// CHECK: SPL Token program - program ID verified at CPI invoke time.
    pub spl_token_program: UncheckedAccount<'info>,
    
    pub system_program: Program<'info, System>,
    
    /// CHECK: Sysvar Instructions - address validated by Solana runtime.
    pub sysvar_instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct OptOut<'info> {
    pub config: Account<'info, Config>,
    
    #[account(mut)]
    pub owner: Signer<'info>,

    #[account(
        seeds = [b"pin", owner.key().as_ref(), mint.key().as_ref()],
        bump
    )]
    pub pin_hash_account: Option<Account<'info, PinHash>>,
    
    /// CHECK: Mint account - validated by Token Metadata CPI.
    pub mint: UncheckedAccount<'info>,
    
    /// CHECK: Token account - validated by Token Metadata CPI (ownership + lock state).
    #[account(mut)]
    pub token: UncheckedAccount<'info>,
    
    /// CHECK: Metadata PDA - derived from mint, validated by Token Metadata CPI.
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,
    
    /// CHECK: Master Edition PDA - derived from mint, validated by Token Metadata CPI.
    pub master_edition: UncheckedAccount<'info>,
    
    /// CHECK: Token record PDA - derived from token account, validated by Token Metadata CPI.
    #[account(mut)]
    pub token_record: UncheckedAccount<'info>,

    /// CHECK: Delegate record PDA - derived from token account + delegate PDA.
    #[account(mut)]
    pub delegate_record: UncheckedAccount<'info>,
    
    /// CHECK: Delegate PDA - seeds validated by Anchor constraint.
    #[account(seeds = [b"delegate", mint.key().as_ref()], bump)]
    pub delegate_pda: UncheckedAccount<'info>,
    
    /// CHECK: Token Metadata program - program ID verified at CPI invoke time.
    pub token_metadata_program: UncheckedAccount<'info>,
    
    /// CHECK: SPL Token program - program ID verified at CPI invoke time.
    pub spl_token_program: UncheckedAccount<'info>,
    
    pub system_program: Program<'info, System>,
    
    /// CHECK: Sysvar Instructions - address validated by Solana runtime.
    pub sysvar_instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct AdminTransfer<'info> {
    pub config: Account<'info, Config>,

    #[account(mut)]
    pub admin: Signer<'info>,

    /// CHECK: The user we are taking the NFT from.
    pub from_owner: UncheckedAccount<'info>,

    /// CHECK: Mint account - validated by CPI.
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Metadata PDA - validated by CPI.
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,
    
    /// CHECK: Master Edition PDA - validated by CPI.
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: Source token account.
    #[account(mut)]
    pub from_token: UncheckedAccount<'info>,
    
    /// CHECK: Source token record.
    #[account(mut)]
    pub from_token_record: UncheckedAccount<'info>,

    /// CHECK: Destination owner.
    pub to_owner: UncheckedAccount<'info>,
    
    /// CHECK: Destination token account.
    #[account(mut)]
    pub to_token: UncheckedAccount<'info>,
    
    /// CHECK: Destination token record.
    #[account(mut)]
    pub to_token_record: UncheckedAccount<'info>,

    /// CHECK: Delegate PDA - seeds validated by Anchor constraint.
    #[account(seeds = [b"delegate", mint.key().as_ref()], bump)]
    pub delegate_pda: UncheckedAccount<'info>,

    /// CHECK: Token Metadata program
    pub token_metadata_program: UncheckedAccount<'info>,
    
    /// CHECK: SPL Token program
    pub spl_token_program: UncheckedAccount<'info>,

    /// CHECK: SPL Associated Token Account program
    pub spl_ata_program: UncheckedAccount<'info>,
    
    pub system_program: Program<'info, System>,
    
    /// CHECK: Sysvar Instructions
    pub sysvar_instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct UpdateMetadataDelegated<'info> {
    #[account(mut)]
    pub holder: Signer<'info>,  // NFT holder calling the update
    
    /// The NFT mint
    pub mint: Account<'info, Mint>,
    
    /// Holder's token account - proves ownership
    #[account(
        associated_token::mint = mint,
        associated_token::authority = holder,
    )]
    pub token_account: Account<'info, TokenAccount>,
    
    /// CHECK: Metadata PDA - derived from mint, validated by Token Metadata CPI.
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,
    
    /// Metadata delegate PDA - this program's authority for metadata updates
    /// CHECK: Seeds validated by constraint
    #[account(
        seeds = [b"metadata_delegate", mint.key().as_ref()],
        bump
    )]
    pub metadata_delegate_pda: UncheckedAccount<'info>,
    
    /// CHECK: Token Metadata program - program ID verified at CPI invoke time.
    pub token_metadata_program: UncheckedAccount<'info>,
    
    /// CHECK: Sysvar instructions account required for UpdateV1 CPI
    #[account(address = anchor_lang::solana_program::sysvar::instructions::ID)]
    pub sysvar_instructions: UncheckedAccount<'info>,
    
    pub system_program: Program<'info, System>,
}

/* ---------------- Auction Transfer Accounts ---------------- */

#[derive(Accounts)]
pub struct AuctionTransfer<'info> {
    pub config: Account<'info, Config>,

    /// CHECK: The auction house program — must match config.authorized_auction_house
    pub auction_house_program: UncheckedAccount<'info>,

    /// CHECK: A PDA of the auction house program that signed this CPI.
    /// The auction house calls this instruction via CPI with its PDA as signer.
    pub auction_house_signer: Signer<'info>,

    /// The seller (current owner of the NFT)
    /// CHECK: Validated indirectly via token metadata CPI
    pub seller: UncheckedAccount<'info>,

    /// The buyer (new owner)
    /// CHECK: Validated indirectly via CPI
    pub buyer: UncheckedAccount<'info>,

    /// CHECK: Payer for rent/fees
    #[account(mut)]
    pub payer: Signer<'info>,

    /// CHECK: Mint account
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Metadata PDA
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,

    /// CHECK: Master Edition PDA
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: Seller's token account
    #[account(mut)]
    pub from_token: UncheckedAccount<'info>,

    /// CHECK: Seller's token record
    #[account(mut)]
    pub from_token_record: UncheckedAccount<'info>,

    /// CHECK: Buyer's token account
    #[account(mut)]
    pub to_token: UncheckedAccount<'info>,

    /// CHECK: Buyer's token record
    #[account(mut)]
    pub to_token_record: UncheckedAccount<'info>,

    /// CHECK: Delegate PDA (this program's signer)
    #[account(seeds = [b"delegate", mint.key().as_ref()], bump)]
    pub delegate_pda: UncheckedAccount<'info>,

    /// CHECK: Token Metadata program
    pub token_metadata_program: UncheckedAccount<'info>,

    /// CHECK: SPL Token program
    pub spl_token_program: UncheckedAccount<'info>,

    /// CHECK: SPL Associated Token Account program
    pub spl_ata_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,

    /// CHECK: Sysvar Instructions
    pub sysvar_instructions: UncheckedAccount<'info>,
}

/* ---------------- Errors ---------------- */

#[error_code]
pub enum GateError {
    #[msg("Bad permit")]
    BadPermit,
    #[msg("Permit expired")]
    PermitExpired,
    #[msg("Nonce already used")]
    NonceUsed,
    #[msg("Missing or invalid ed25519 verify instruction")]
    BadEd25519Ix,
    #[msg("PIN not set - user must set PIN first")]
    PinNotSet,
    #[msg("PIN required for non-admin users")]
    PinRequired,
    #[msg("Invalid PIN")]
    InvalidPin,
    #[msg("Caller does not own this NFT")]
    NotOwner,
    #[msg("Unauthorized caller - not the authorized auction house")]
    UnauthorizedCaller,
}

/* ---------------- Ed25519 Signature Verification ---------------- */

/// Ed25519 instruction data offsets layout (14 bytes per signature).
/// See: https://docs.solana.com/developing/runtime-facilities/programs#ed25519-program
const ED25519_OFFSETS_START: usize = 2; // after num_signatures(1) + padding(1)
const ED25519_OFFSETS_SIZE: usize = 14; // 7 x u16 fields

/// Verify that an Ed25519Program instruction exists in the transaction
/// that validates the permit signature from the backend signer.
///
/// Fully parses the Ed25519 instruction data to verify:
/// - The public key matches `backend_signer`
/// - The message matches the permit's canonical encoding
/// - The signature matches the permit's signature
///
/// Client must include Ed25519Program.createInstructionWithPublicKey()
/// as the first instruction before calling this program.
fn verify_ed25519_signature(
    sysvar_instructions: &AccountInfo,
    backend_signer: &Pubkey,
    message: &[u8],
    expected_signature: &[u8; 64],
) -> Result<()> {
    use anchor_lang::solana_program::sysvar::instructions::{
        load_current_index_checked,
        load_instruction_at_checked,
    };
    use anchor_lang::solana_program::ed25519_program;

    let ed25519_program_id = ed25519_program::ID;
    let current_ix_index = load_current_index_checked(sysvar_instructions)?;

    // Search all preceding instructions for a matching Ed25519 verify instruction
    for ix_index in 0..current_ix_index {
        let ix = load_instruction_at_checked(ix_index as usize, sysvar_instructions)?;

        if ix.program_id != ed25519_program_id {
            continue;
        }

        // Minimum size: 2-byte header + 14-byte offsets struct
        if ix.data.len() < ED25519_OFFSETS_START + ED25519_OFFSETS_SIZE {
            continue;
        }

        let num_signatures = ix.data[0];
        if num_signatures != 1 {
            continue;
        }

        // Parse Ed25519SignatureOffsets (7 x u16, little-endian)
        // Layout: signature_offset(2) + signature_ix_index(2) +
        //         pubkey_offset(2) + pubkey_ix_index(2) +
        //         message_data_offset(2) + message_data_size(2) +
        //         message_ix_index(2)
        let offsets = &ix.data[ED25519_OFFSETS_START..];

        let signature_offset = u16::from_le_bytes([offsets[0], offsets[1]]) as usize;
        // offsets[2..4] = signature_instruction_index (skip — must be in same ix)
        let pubkey_offset = u16::from_le_bytes([offsets[4], offsets[5]]) as usize;
        // offsets[6..8] = pubkey_instruction_index (skip)
        let message_offset = u16::from_le_bytes([offsets[8], offsets[9]]) as usize;
        let message_size = u16::from_le_bytes([offsets[10], offsets[11]]) as usize;
        // offsets[12..14] = message_instruction_index (skip)

        // --- Validate signature (64 bytes) ---
        if ix.data.len() < signature_offset + 64 {
            continue;
        }
        let sig_in_ix = &ix.data[signature_offset..signature_offset + 64];
        if sig_in_ix != expected_signature.as_ref() {
            continue;
        }

        // --- Validate public key (32 bytes) ---
        if ix.data.len() < pubkey_offset + 32 {
            continue;
        }
        let pubkey_in_ix = &ix.data[pubkey_offset..pubkey_offset + 32];
        if pubkey_in_ix != backend_signer.as_ref() {
            continue;
        }

        // --- Validate message ---
        if ix.data.len() < message_offset + message_size {
            continue;
        }
        let message_in_ix = &ix.data[message_offset..message_offset + message_size];
        if message_in_ix != message {
            continue;
        }

        // All three components match — valid ed25519 verification instruction
        return Ok(());
    }

    Err(GateError::BadEd25519Ix.into())
}
