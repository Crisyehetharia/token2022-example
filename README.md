# Token-2022 Example — Transfer Fee Mint on Solana Devnet

by alifuru

A small, runnable example of Solana's Token-2022 program
(`TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`): create a mint with the
**TransferFee extension**, mint tokens, transfer them, watch the fee get
withheld in the destination account, then harvest it back to the mint.
Plus a hand-written TLV extension parser and a transfer-hook walkthrough.

Devnet only. No real funds anywhere in this project.

## Status — LIVE on devnet ✅ (16 Dec 2026)

- **Mint:** [`BrDDHqB4DhFS9XT88ZxwQQz9XW4c5FG9RDmauPbYoA59`](https://explorer.solana.com/address/BrDDHqB4DhFS9XT88ZxwQQz9XW4c5FG9RDmauPbYoA59?cluster=devnet)
- Owner program verified on-chain: `TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb`
  (Token-2022), account 278 bytes, `AccountType` @165 = 1 (mint),
  TLV extension type 1 (`TransferFeeConfig`) at offset 166, length 108.
- Scripts, TLV parser, and unit tests complete (5/5 tests pass).
- All four transactions **finalized** on devnet (`err = null`, verified
  via `getSignatureStatuses`):

  | Step | Transaction |
  |---|---|
  | Create mint + TransferFeeConfig | [`TQusRuasydR5qjgmHu1ohZavNYTXEPxKyXriS7LDsHwDB7PtCFmdsgdwRGwEmEwUrRYyRbYkQdsMTbze5BwcVRA`](https://explorer.solana.com/tx/TQusRuasydR5qjgmHu1ohZavNYTXEPxKyXriS7LDsHwDB7PtCFmdsgdwRGwEmEwUrRYyRbYkQdsMTbze5BwcVRA?cluster=devnet) |
  | Mint 1,000 tokens | [`3NaAo39pHVXt2T3aR1kbrd3itCVLeZY6YJnJzGyWeVxcahnJsK1DiaPZSkpG4j6aHRNioRaJ8j6um5XRFfFNxHjT`](https://explorer.solana.com/tx/3NaAo39pHVXt2T3aR1kbrd3itCVLeZY6YJnJzGyWeVxcahnJsK1DiaPZSkpG4j6aHRNioRaJ8j6um5XRFfFNxHjT?cluster=devnet) |
  | Transfer 100 (fee 1 withheld) | [`3STThNdRuzp9wJQHEe9x8YxwnkxeWZgTScYETAAGLT1mvg3moXbumDUanMcxmCcSDBcogdsdtGEk2Ue4zX7TDSKm`](https://explorer.solana.com/tx/3STThNdRuzp9wJQHEe9x8YxwnkxeWZgTScYETAAGLT1mvg3moXbumDUanMcxmCcSDBcogdsdtGEk2Ue4zX7TDSKm?cluster=devnet) |
  | Harvest withheld fee to mint | [`2BfqG8TsCE6t96bdLHcTwHSGuDf3EJrL3waHwkRLbeTsqD5dz3Z3Wrxx4h284K7oPLakgN3voLkQNRXdRH6YBuzg`](https://explorer.solana.com/tx/2BfqG8TsCE6t96bdLHcTwHSGuDf3EJrL3waHwkRLbeTsqD5dz3Z3Wrxx4h284K7oPLakgN3voLkQNRXdRH6YBuzg?cluster=devnet) |

- Demo numbers (6 decimals, raw amounts): minted `1,000,000,000`
  (1,000 tokens) → transferred `100,000,000` (100) → receiver balance
  `99,000,000` (99), fee withheld `1,000,000` (1 token = 1%) → after
  harvest, `TransferFeeConfig.withheldAmount` on the mint =
  `1,000,000`, supply still `1,000,000,000`.
- Full machine-readable record: `devnet-state.json` (written by
  `npm run create`; re-running creates a fresh mint and overwrites it).

> Confirmation note: this workspace's egress proxy breaks `wss://`
> (EPROTO), so `src/create-mint.js` never opens a websocket — it sends
> raw transactions over HTTP and polls `getSignatureStatuses` until
> confirmed / error / blockhash expiry, rebroadcasting every 5s.

## Run it

```bash
npm install
npm test            # TLV parser unit tests
npm run create      # create mint + demo transfer + harvest (devnet)
npm run inspect     # dump the mint's TLV extension entries
```

### Funding the payer (faucet)

Solana closed the devnet RPC faucet (`requestAirdrop` returns
`410 Gone`), so fund the payer from the web faucet first. The script
creates a devnet-only payer keypair in `.keys/` (gitignored, never
commit it) and prints its address; fund it with devnet SOL at
<https://faucet.solana.com> (select **Devnet**), then run
`npm run create`.

Current payer address for this workspace (funded, ~4.99 SOL devnet
remaining after the run above):
`33QAU3ZQ9EnvyKiPGBPHVx72TK9mwmWoZeJWYk11Gyt2`

## What the demo does

1. Creates a mint (6 decimals) with `TransferFeeConfig`:
   1% fee (100 basis points), capped at 1.0 token per transfer.
   Extension config is initialized **before** the mint itself — the
   ordering Token-2022 requires.
2. Mints 1,000 tokens to the payer's associated token account.
3. Transfers 100 tokens to a second account. The receiver gets **99**;
   1 token is withheld inside the receiver's token account
   (`TransferFeeAmount` extension).
4. Harvests the withheld fee back to the mint
   (`HarvestWithheldTokensToMint`), where it accumulates in
   `TransferFeeConfig.withheldAmount` until withdrawn by the
   withdraw authority.

## TLV layout (why the parser exists)

A Token-2022 mint account is the classic 82-byte mint, zero-padded to
offset 165. Byte 165 is `AccountType` (1 = mint, 2 = token account).
From offset 166 come TLV entries: `type u16 LE`, `length u16 LE`
(value length, header excluded), then the value. Type 0
(`Uninitialized`) ends the list. `src/tlv.js` parses this by hand with
bounds checking; `src/inspect-mint.js` dumps a live mint's entries.

## Transfer hook

See [`transfer-hook/README.md`](transfer-hook/README.md) — what the
`TransferHook` extension does, an Anchor program sketch, and its
failure modes. Example code only; not compiled or deployed (no
Rust/Anchor toolchain on the build machine).

## Audit-relevant bug classes (Token-2022)

- **Received != sent:** transfer fees skim in transit. Vaults/AMMs that
  credit the requested amount instead of the balance delta leak funds.
- **Permanent delegate:** a third party can move users' tokens without
  their signature. Protocols that ignore this misjudge custody.
- **Transfer hook:** arbitrary CPI on every transfer — selective
  failure freezes liquidity; upgradeable hook = rules can change after
  integration; unvalidated extra accounts are a classic injection bug.
- **Scaled UI / interest-bearing amounts:** UI amount != raw amount.
  Accounting or oracle code reading UI amounts misprices everything.
- **Default account state frozen + thaw authority:** tokens can be
  frozen unilaterally by the issuer.
- **Hand-rolled TLV parsers:** missing bounds checks, duplicate types,
  AccountType confusion, non-zero padding accepted.

## Layout

```
src/create-mint.js    create mint, demo transfer, harvest (devnet)
src/inspect-mint.js   dump TLV extensions of a mint account
src/tlv.js            hand-written TLV parser
test/tlv.test.js      parser unit tests (node --test)
transfer-hook/        transfer hook walkthrough + Anchor sketch
```
