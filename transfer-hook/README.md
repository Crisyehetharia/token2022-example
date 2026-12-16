# Transfer Hook example (not deployed yet)

Status: **example code only — not deployed.** The build machine for this
example has no Rust/Anchor toolchain, so the program below has not been
compiled or deployed. Nothing here is live on devnet yet.

## What a transfer hook is

The Token-2022 `TransferHook` extension stores a program ID on the mint.
Every transfer of that token makes the token program CPI into that
program's `execute` instruction. If the hook errors, the whole transfer
fails. Typical uses: allowlists/blocklists, royalty enforcement,
compliance checks, game logic ("only transferable inside the game").

Mint-side setup (TypeScript, spl-token):

```ts
import { ExtensionType, getMintLen,
  createInitializeTransferHookInstruction } from '@solana/spl-token';

const extensions = [ExtensionType.TransferHook];
const mintLen = getMintLen(extensions);
// in the create-mint transaction, BEFORE initializeMint:
createInitializeTransferHookInstruction(
  mint, authority, hookProgramId, TOKEN_2022_PROGRAM_ID,
);
```

Token accounts also need extra account metas: the hook program must
publish an `ExtraAccountMetaList` PDA
(seeds: `["extra-account-metas", mint]`) so clients know which extra
accounts to pass on every transfer. Transfers must then be built with
`createTransferCheckedWithTransferHookInstruction` (spl-token helper),
which resolves those metas automatically.

## Hook program sketch (Anchor)

```rust
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{Mint, TokenAccount};
use spl_transfer_hook_interface::instruction::TransferHookInstruction;

declare_id!("11111111111111111111111111111111"); // replace after deploy

#[program]
pub mod transfer_hook_example {
    use super::*;

    // Called by Token-2022 on EVERY transfer of the mint.
    // Returning an error blocks the transfer.
    pub fn transfer_hook(ctx: Context<TransferHook>, amount: u64) -> Result<()> {
        // Example rule: block transfers above 10,000 tokens.
        require!(amount <= 10_000_000_000, HookError::AmountTooLarge);
        msg!("transfer hook ok: {} raw units", amount);
        Ok(())
    }

    // One-time: publish the extra account metas clients must pass.
    pub fn initialize_extra_account_meta_list(
        ctx: Context<InitializeExtraAccountMetaList>,
    ) -> Result<()> {
        // ... allocate + write ExtraAccountMetaList (empty list here,
        // this hook needs no extra accounts beyond source/mint/dest/owner)
        Ok(())
    }
}

#[derive(Accounts)]
pub struct TransferHook<'info> {
    #[account(token::mint = mint, token::authority = owner)]
    pub source_token: InterfaceAccount<'info, TokenAccount>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(token::mint = mint)]
    pub destination_token: InterfaceAccount<'info, TokenAccount>,
    pub owner: Signer<'info>,
    /// CHECK: extra-account-metas PDA, validated by seeds
    #[account(seeds = [b"extra-account-metas", mint.key().as_ref()], bump)]
    pub extra_account_meta_list: UncheckedAccount<'info>,
}

#[error_code]
pub enum HookError {
    #[msg("transfer amount above hook limit")]
    AmountTooLarge,
}
```

## Audit-relevant failure modes

- **Selective failure = freeze:** a hook that errors for specific
  wallets/amounts can trap other people's liquidity. Any protocol
  accepting hook tokens inherits the hook author's power.
- **Reentrancy via CPI:** the hook runs mid-transfer; programs that
  assume "transfer either fully happened or not at all" must reason
  about state visible to the hook.
- **Upgradeable hook program:** if the hook program has an upgrade
  authority, its rules can change after a protocol integrates the token.
- **Extra metas as attack surface:** client-supplied extra accounts
  must be validated in the hook (owner, seeds, mint binding) — the
  classic "pass your own config account" bug.
- **Hook + transfer fee together:** received amount != sent amount AND
  a CPI runs; vault accounting must use balance deltas, never the
  requested amount.
