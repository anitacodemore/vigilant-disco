use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::token::TokenAccount;
use mpl_token_metadata::instructions::{
    DelegateSaleV1CpiBuilder,
    RevokeSaleV1CpiBuilder,
    TransferV1CpiBuilder,
};

declare_id!("7gBfT9S3pXUPv6xw4BzZHWD7dsUJYDDtkWDGAdteJovt");

#[program]
pub mod auctionhouse {
    use super::*;

    /// Initialize the marketplace configuration
    pub fn initialize(
        ctx: Context<Initialize>,
        fee_basis_points: u16,
    ) -> Result<()> {
        require!(fee_basis_points <= 10_000, AuctionError::InvalidFee);
        let cfg = &mut ctx.accounts.marketplace_config;
        cfg.admin = ctx.accounts.admin.key();
        cfg.fee_basis_points = fee_basis_points;
        cfg.treasury = ctx.accounts.treasury.key();
        cfg.bump = ctx.bumps.marketplace_config;
        Ok(())
    }

    /// Seller lists an unlocked pNFT for sale.
    /// 1) Verifies the NFT is UNLOCKED (not locked by pnft_gate or anything else)
    /// 2) Delegates Sale authority to the marketplace PDA
    /// 3) Creates a Listing PDA
    pub fn list_nft(ctx: Context<ListNft>, price: u64) -> Result<()> {
        require!(price > 0, AuctionError::InvalidPrice);

        // Verify caller owns the token
        let token_account = &ctx.accounts.seller_token;
        require!(token_account.amount == 1, AuctionError::NotTokenOwner);
        require_keys_eq!(
            token_account.mint,
            ctx.accounts.mint.key(),
            AuctionError::MintMismatch
        );
        require_keys_eq!(
            token_account.owner,
            ctx.accounts.seller.key(),
            AuctionError::NotTokenOwner
        );

        // Verify NFT is UNLOCKED by reading the token record
        // Token record byte 2 = state: 0=Unlocked, 1=Listed, 2=Locked
        let token_record_info = &ctx.accounts.token_record;
        if !token_record_info.data_is_empty() {
            let data = token_record_info.try_borrow_data()?;
            // Token record layout: key(1) + bump(1) + state(1) + ...
            if data.len() > 2 {
                let state = data[2];
                require!(state != 2, AuctionError::NftIsLocked); // 2 = Locked
            }
        }

        // Delegate Sale authority to the marketplace PDA
        // This allows the marketplace to transfer the NFT when someone buys
        DelegateSaleV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .delegate(&ctx.accounts.marketplace_config.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .master_edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .token(&ctx.accounts.seller_token.to_account_info())
            .authority(&ctx.accounts.seller.to_account_info())
            .payer(&ctx.accounts.seller.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .amount(1)
            .invoke()?;

        // Create listing
        let listing = &mut ctx.accounts.listing;
        listing.seller = ctx.accounts.seller.key();
        listing.mint = ctx.accounts.mint.key();
        listing.price = price;
        listing.created_at = Clock::get()?.unix_timestamp;
        listing.bump = ctx.bumps.listing;

        msg!(
            "Listed pNFT {} for {} lamports by {}",
            listing.mint,
            listing.price,
            listing.seller
        );

        Ok(())
    }

    /// Buyer purchases a listed pNFT.
    /// 1) Transfer SOL (seller + treasury fee)
    /// 2) Transfer pNFT via marketplace Sale delegate
    pub fn buy_nft(ctx: Context<BuyNft>) -> Result<()> {
        let listing = &ctx.accounts.listing;
        let price = listing.price;
        let fee_bps = ctx.accounts.marketplace_config.fee_basis_points as u64;

        // Calculate fee
        let fee = price
            .checked_mul(fee_bps)
            .ok_or(AuctionError::Overflow)?
            .checked_div(10_000)
            .ok_or(AuctionError::Overflow)?;
        let seller_amount = price
            .checked_sub(fee)
            .ok_or(AuctionError::Overflow)?;

        // 1) SOL: buyer -> seller
        system_program::transfer(
            CpiContext::new(
                ctx.accounts.system_program.to_account_info(),
                system_program::Transfer {
                    from: ctx.accounts.buyer.to_account_info(),
                    to: ctx.accounts.seller.to_account_info(),
                },
            ),
            seller_amount,
        )?;

        // 2) SOL: buyer -> treasury (fee)
        if fee > 0 {
            system_program::transfer(
                CpiContext::new(
                    ctx.accounts.system_program.to_account_info(),
                    system_program::Transfer {
                        from: ctx.accounts.buyer.to_account_info(),
                        to: ctx.accounts.treasury.to_account_info(),
                    },
                ),
                fee,
            )?;
        }

        // 3) Transfer pNFT: seller -> buyer using marketplace Sale delegate
        let marketplace_bump = ctx.accounts.marketplace_config.bump;
        let signer_seeds: &[&[&[u8]]] = &[&[
            b"marketplace_config",
            &[marketplace_bump],
        ]];

        TransferV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .authority(&ctx.accounts.marketplace_config.to_account_info())
            .token_owner(&ctx.accounts.seller.to_account_info())
            .token(&ctx.accounts.from_token.to_account_info())
            .destination_owner(&ctx.accounts.buyer.to_account_info())
            .destination_token(&ctx.accounts.to_token.to_account_info())
            .destination_token_record(Some(&ctx.accounts.to_token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.from_token_record.to_account_info()))
            .payer(&ctx.accounts.buyer.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(&ctx.accounts.spl_token_program.to_account_info())
            .spl_ata_program(&ctx.accounts.spl_ata_program.to_account_info())
            .invoke_signed(signer_seeds)?;

        msg!(
            "Sold pNFT {} for {} lamports (fee: {} lamports)",
            listing.mint,
            price,
            fee
        );

        Ok(())
    }

    /// Seller cancels their listing.
    /// 1) Revoke Sale delegate from marketplace PDA
    /// 2) Close listing PDA (rent returned)
    pub fn cancel_listing(ctx: Context<CancelListing>) -> Result<()> {
        // Revoke Sale delegate from marketplace PDA
        RevokeSaleV1CpiBuilder::new(&ctx.accounts.token_metadata_program.to_account_info())
            .delegate(&ctx.accounts.marketplace_config.to_account_info())
            .metadata(&ctx.accounts.metadata.to_account_info())
            .master_edition(Some(&ctx.accounts.master_edition.to_account_info()))
            .token_record(Some(&ctx.accounts.token_record.to_account_info()))
            .mint(&ctx.accounts.mint.to_account_info())
            .token(&ctx.accounts.seller_token.to_account_info())
            .authority(&ctx.accounts.seller.to_account_info())
            .payer(&ctx.accounts.seller.to_account_info())
            .system_program(&ctx.accounts.system_program.to_account_info())
            .sysvar_instructions(&ctx.accounts.sysvar_instructions.to_account_info())
            .spl_token_program(Some(&ctx.accounts.spl_token_program.to_account_info()))
            .invoke()?;

        msg!(
            "Cancelled listing for pNFT {} by {}",
            ctx.accounts.listing.mint,
            ctx.accounts.listing.seller
        );
        // Listing account closed via `close` constraint
        Ok(())
    }
}

/* ---------------- Data Accounts ---------------- */

#[account]
pub struct MarketplaceConfig {
    pub admin: Pubkey,           // 32
    pub fee_basis_points: u16,   // 2 (e.g. 250 = 2.5%)
    pub treasury: Pubkey,        // 32
    pub bump: u8,                // 1
}

// Space: 8 (discriminator) + 32 + 2 + 32 + 1 = 75
const MARKETPLACE_CONFIG_SIZE: usize = 8 + 32 + 2 + 32 + 1;

#[account]
pub struct Listing {
    pub seller: Pubkey,    // 32
    pub mint: Pubkey,      // 32
    pub price: u64,        // 8 (lamports)
    pub created_at: i64,   // 8
    pub bump: u8,          // 1
}

// Space: 8 (discriminator) + 32 + 32 + 8 + 8 + 1 = 89
const LISTING_SIZE: usize = 8 + 32 + 32 + 8 + 8 + 1;

/* ---------------- Account Contexts ---------------- */

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,

    #[account(
        init,
        payer = admin,
        space = MARKETPLACE_CONFIG_SIZE,
        seeds = [b"marketplace_config"],
        bump
    )]
    pub marketplace_config: Account<'info, MarketplaceConfig>,

    /// CHECK: Treasury wallet to receive marketplace fees
    pub treasury: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ListNft<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,

    /// CHECK: Mint account of the NFT being listed
    pub mint: UncheckedAccount<'info>,

    /// Seller's token account — proves ownership
    #[account(
        mut,
        associated_token::mint = mint,
        associated_token::authority = seller,
    )]
    pub seller_token: Account<'info, TokenAccount>,

    /// CHECK: Metadata PDA
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,

    /// CHECK: Master Edition PDA
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: Token Record PDA (used to check lock state + delegate)
    #[account(mut)]
    pub token_record: UncheckedAccount<'info>,

    #[account(
        init,
        payer = seller,
        space = LISTING_SIZE,
        seeds = [b"listing", mint.key().as_ref()],
        bump
    )]
    pub listing: Account<'info, Listing>,

    pub marketplace_config: Account<'info, MarketplaceConfig>,

    /// CHECK: Token Metadata program
    pub token_metadata_program: UncheckedAccount<'info>,

    /// CHECK: SPL Token program
    pub spl_token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,

    /// CHECK: Sysvar Instructions
    pub sysvar_instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct BuyNft<'info> {
    pub marketplace_config: Account<'info, MarketplaceConfig>,

    /// The listing being purchased — closed after buy
    #[account(
        mut,
        close = seller,
        seeds = [b"listing", mint.key().as_ref()],
        bump = listing.bump,
        has_one = seller,
        has_one = mint,
    )]
    pub listing: Account<'info, Listing>,

    /// Buyer pays SOL and signs
    #[account(mut)]
    pub buyer: Signer<'info>,

    /// CHECK: Seller receives SOL payment
    #[account(mut)]
    pub seller: UncheckedAccount<'info>,

    /// CHECK: Treasury wallet for marketplace fees
    #[account(
        mut,
        constraint = treasury.key() == marketplace_config.treasury @ AuctionError::InvalidTreasury
    )]
    pub treasury: UncheckedAccount<'info>,

    /// CHECK: NFT mint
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
pub struct CancelListing<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,

    /// CHECK: Mint of the listed NFT
    pub mint: UncheckedAccount<'info>,

    /// CHECK: Seller's token account
    #[account(mut)]
    pub seller_token: UncheckedAccount<'info>,

    /// CHECK: Metadata PDA
    #[account(mut)]
    pub metadata: UncheckedAccount<'info>,

    /// CHECK: Master Edition PDA
    pub master_edition: UncheckedAccount<'info>,

    /// CHECK: Token Record PDA
    #[account(mut)]
    pub token_record: UncheckedAccount<'info>,

    #[account(
        mut,
        close = seller,
        seeds = [b"listing", mint.key().as_ref()],
        bump = listing.bump,
        has_one = seller @ AuctionError::NotListingSeller,
    )]
    pub listing: Account<'info, Listing>,

    pub marketplace_config: Account<'info, MarketplaceConfig>,

    /// CHECK: Token Metadata program
    pub token_metadata_program: UncheckedAccount<'info>,

    /// CHECK: SPL Token program
    pub spl_token_program: UncheckedAccount<'info>,

    pub system_program: Program<'info, System>,

    /// CHECK: Sysvar Instructions
    pub sysvar_instructions: UncheckedAccount<'info>,
}

/* ---------------- Errors ---------------- */

#[error_code]
pub enum AuctionError {
    #[msg("Invalid fee basis points (must be <= 10000)")]
    InvalidFee,
    #[msg("Price must be greater than zero")]
    InvalidPrice,
    #[msg("Caller does not own the token")]
    NotTokenOwner,
    #[msg("Mint mismatch")]
    MintMismatch,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Not the listing seller")]
    NotListingSeller,
    #[msg("Invalid treasury account")]
    InvalidTreasury,
    #[msg("NFT is locked -- unlock it before listing")]
    NftIsLocked,
}
