// Inspect a Token-2022 mint account: dump raw TLV extension entries.
// Usage: node src/inspect-mint.js [mintAddress]   (defaults to devnet-state.json)
// by alifuru
import { Connection, PublicKey, clusterApiUrl } from '@solana/web3.js';
import { readFileSync, existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTlvExtensions, EXTENSION_NAMES } from './tlv.js';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
let mintAddress = process.argv[2];
if (!mintAddress && existsSync(`${root}/devnet-state.json`)) {
  mintAddress = JSON.parse(readFileSync(`${root}/devnet-state.json`, 'utf8')).mint;
}
if (!mintAddress) {
  console.error('No mint address given and no devnet-state.json found.');
  process.exit(1);
}

const connection = new Connection(clusterApiUrl('devnet'), 'confirmed');
const info = await connection.getAccountInfo(new PublicKey(mintAddress));
if (!info) {
  console.error('Account not found on devnet:', mintAddress);
  process.exit(1);
}
console.log('Mint:', mintAddress);
console.log('Owner program:', info.owner.toBase58());
console.log('Account size:', info.data.length, 'bytes');
console.log('AccountType byte @165:', info.data[165], '(1 = mint, 2 = token account)');
for (const ext of parseTlvExtensions(info.data)) {
  console.log(
    `Extension type ${ext.type} (${EXTENSION_NAMES[ext.type] ?? 'unknown'}) ` +
    `at offset ${ext.offset}, length ${ext.length} bytes`,
  );
}
