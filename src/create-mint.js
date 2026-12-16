// Create a Token-2022 mint with the TransferFee extension on Solana DEVNET.
// by alifuru — portfolio example. Devnet only, no real funds.
//
// Flow:
//   1. Load (or create) a local devnet-only payer keypair in .keys/
//   2. Airdrop devnet SOL (faucet, no captcha via RPC requestAirdrop)
//   3. Create mint with TransferFeeConfig extension (1% fee, capped)
//   4. Mint tokens to payer ATA, transfer some to a second ATA
//   5. Show the withheld fee sitting in the destination account,
//      then harvest it back to the mint
import {
  Connection, Keypair, SystemProgram, Transaction,
  LAMPORTS_PER_SOL, clusterApiUrl,
} from '@solana/web3.js';
import {
  TOKEN_2022_PROGRAM_ID, ExtensionType, getMintLen,
  createInitializeTransferFeeConfigInstruction,
  createInitializeMintInstruction, createAssociatedTokenAccountInstruction,
  getAssociatedTokenAddressSync, createMintToInstruction,
  createTransferCheckedWithFeeInstruction, getAccount,
  createHarvestWithheldTokensToMintInstruction, getMint,
  getTransferFeeConfig,
} from '@solana/spl-token';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const keysDir = `${root}/.keys`;
const payerPath = `${keysDir}/devnet-payer.json`;
const statePath = `${root}/devnet-state.json`;

function loadOrCreatePayer() {
  if (existsSync(payerPath)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(payerPath, 'utf8'))));
  }
  mkdirSync(keysDir, { recursive: true });
  const kp = Keypair.generate();
  writeFileSync(payerPath, JSON.stringify([...kp.secretKey]), { mode: 0o600 });
  console.log('Created new devnet-only payer keypair:', kp.publicKey.toBase58());
  return kp;
}

// Confirmation WITHOUT websocket: the VM egress proxy breaks wss://
// (EPROTO wrong version number), which made confirmTransaction hang until
// blockheight expiry even though plain HTTP RPC works. So: sign, send the
// raw transaction over HTTP, rebroadcast periodically, and poll
// getSignatureStatuses until confirmed / error / blockhash expiry.
async function pollConfirm(connection, signature, lastValidBlockHeight, timeoutMs = 90_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const { value } = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: true,
    });
    const status = value[0];
    if (status?.err) {
      throw new Error(`Transaction ${signature} failed on-chain: ${JSON.stringify(status.err)}`);
    }
    if (status && (status.confirmationStatus === 'confirmed' || status.confirmationStatus === 'finalized')) {
      return status;
    }
    if (lastValidBlockHeight != null) {
      const height = await connection.getBlockHeight('confirmed');
      if (height > lastValidBlockHeight && !status) {
        throw new Error(`Transaction ${signature} expired: block height ${height} > lastValidBlockHeight ${lastValidBlockHeight}`);
      }
    }
    await new Promise(r => setTimeout(r, 1500));
  }
  throw new Error(`Timed out polling confirmation for ${signature}`);
}

async function sendAndPollConfirm(connection, tx, signers) {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);
  const raw = tx.serialize();
  const signature = await connection.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 0 });
  const rebroadcast = setInterval(() => {
    connection.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
  }, 5000);
  try {
    await pollConfirm(connection, signature, lastValidBlockHeight);
  } finally {
    clearInterval(rebroadcast);
  }
  return signature;
}

async function ensureFunds(connection, payer) {
  let balance = await connection.getBalance(payer.publicKey);
  console.log('Payer balance:', balance / LAMPORTS_PER_SOL, 'SOL (devnet)');
  for (let attempt = 1; balance < 0.2 * LAMPORTS_PER_SOL && attempt <= 5; attempt++) {
    try {
      console.log(`Requesting airdrop (attempt ${attempt})...`);
      const sig = await connection.requestAirdrop(payer.publicKey, LAMPORTS_PER_SOL);
      await pollConfirm(connection, sig, null);
    } catch (e) {
      console.log('Airdrop failed:', e.message);
      await new Promise(r => setTimeout(r, 5000));
    }
    balance = await connection.getBalance(payer.publicKey);
    console.log('Payer balance now:', balance / LAMPORTS_PER_SOL, 'SOL');
  }
  if (balance < 0.05 * LAMPORTS_PER_SOL) {
    throw new Error(
      'Devnet faucet did not fund the payer. Fund this address manually ' +
      `at https://faucet.solana.com (devnet): ${payer.publicKey.toBase58()} then re-run.`
    );
  }
}

async function main() {
  // No wsEndpoint and no subscription/confirmTransaction calls anywhere:
  // websocket is never opened, confirmation is HTTP polling (see above).
  const connection = new Connection(clusterApiUrl('devnet'), {
    commitment: 'confirmed',
    confirmTransactionInitialTimeout: 90_000,
  });
  const payer = loadOrCreatePayer();
  console.log('Payer:', payer.publicKey.toBase58());
  await ensureFunds(connection, payer);

  const mintKeypair = Keypair.generate();
  const mint = mintKeypair.publicKey;
  const decimals = 6;
  const feeBasisPoints = 100;          // 1%
  const maxFee = 1_000_000n;           // cap: 1.0 token
  const extensions = [ExtensionType.TransferFeeConfig];
  const mintLen = getMintLen(extensions);
  const rent = await connection.getMinimumBalanceForRentExemption(mintLen);

  const createTx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint,
      space: mintLen,
      lamports: rent,
      programId: TOKEN_2022_PROGRAM_ID,
    }),
    // Extension config MUST be initialized before the mint itself.
    createInitializeTransferFeeConfigInstruction(
      mint, payer.publicKey, payer.publicKey, feeBasisPoints, maxFee,
      TOKEN_2022_PROGRAM_ID,
    ),
    createInitializeMintInstruction(
      mint, decimals, payer.publicKey, null, TOKEN_2022_PROGRAM_ID,
    ),
  );
  const createSig = await sendAndPollConfirm(connection, createTx, [payer, mintKeypair]);
  console.log('Mint created:', mint.toBase58());
  console.log('Create tx:', createSig);

  // Mint 1,000 tokens to payer ATA
  const payerAta = getAssociatedTokenAddressSync(mint, payer.publicKey, false, TOKEN_2022_PROGRAM_ID);
  const mintTx = new Transaction().add(
    createAssociatedTokenAccountInstruction(
      payer.publicKey, payerAta, payer.publicKey, mint, TOKEN_2022_PROGRAM_ID,
    ),
    createMintToInstruction(mint, payerAta, payer.publicKey, 1_000_000_000n, [], TOKEN_2022_PROGRAM_ID),
  );
  const mintSig = await sendAndPollConfirm(connection, mintTx, [payer]);
  console.log('Minted 1,000 tokens to', payerAta.toBase58(), 'tx:', mintSig);

  // Transfer 100 tokens to a second account — 1% fee is withheld there
  const receiver = Keypair.generate();
  const receiverAta = getAssociatedTokenAddressSync(mint, receiver.publicKey, false, TOKEN_2022_PROGRAM_ID);
  const transferAmount = 100_000_000n;              // 100 tokens
  const fee = (transferAmount * BigInt(feeBasisPoints)) / 10_000n; // 1 token
  // spl-token 0.4.x: synchronous, no connection/commitment args.
  const transferIx = createTransferCheckedWithFeeInstruction(
    payerAta, mint, receiverAta, payer.publicKey,
    transferAmount, decimals, fee, [], TOKEN_2022_PROGRAM_ID,
  );
  const transferTx = new Transaction().add(
    createAssociatedTokenAccountInstruction(
      payer.publicKey, receiverAta, receiver.publicKey, mint, TOKEN_2022_PROGRAM_ID,
    ),
    transferIx,
  );
  const transferSig = await sendAndPollConfirm(connection, transferTx, [payer]);
  console.log('Transferred 100 tokens, fee withheld: 1 token. tx:', transferSig);

  const receiverAccount = await getAccount(connection, receiverAta, 'confirmed', TOKEN_2022_PROGRAM_ID);
  console.log('Receiver balance (raw):', receiverAccount.amount.toString(),
    '= 99 tokens received, 1 token withheld as fee in the account');

  // Harvest withheld fees back to the mint
  const harvestTx = new Transaction().add(
    createHarvestWithheldTokensToMintInstruction(mint, [receiverAta], TOKEN_2022_PROGRAM_ID),
  );
  const harvestSig = await sendAndPollConfirm(connection, harvestTx, [payer]);
  console.log('Harvested withheld fee to mint. tx:', harvestSig);

  const mintInfo = await getMint(connection, mint, 'confirmed', TOKEN_2022_PROGRAM_ID);
  const feeConfig = getTransferFeeConfig(mintInfo);
  console.log('Mint supply (raw):', mintInfo.supply.toString());
  console.log('Withheld amount on mint (raw):', feeConfig.withheldAmount.toString());

  const state = {
    cluster: 'devnet',
    mint: mint.toBase58(),
    payer: payer.publicKey.toBase58(),
    decimals,
    feeBasisPoints,
    maxFee: maxFee.toString(),
    transactions: { create: createSig, mintTo: mintSig, transfer: transferSig, harvest: harvestSig },
    demo: {
      mintedRaw: '1000000000',
      transferRaw: transferAmount.toString(),
      feeWithheldRaw: fee.toString(),
      receiverBalanceRaw: receiverAccount.amount.toString(),
      mintSupplyRaw: mintInfo.supply.toString(),
      withheldOnMintRaw: feeConfig.withheldAmount.toString(),
      payerAta: payerAta.toBase58(),
      receiverAta: receiverAta.toBase58(),
    },
    explorer: `https://explorer.solana.com/address/${mint.toBase58()}?cluster=devnet`,
    createdAt: new Date().toISOString(),
  };
  writeFileSync(statePath, JSON.stringify(state, null, 2));
  console.log('\nSaved devnet-state.json');
  console.log('Explorer:', state.explorer);
}

main().catch(e => { console.error(e); process.exit(1); });
