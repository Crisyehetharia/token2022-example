import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTlvExtensions } from '../src/tlv.js';

function mintAccountWith(entries) {
  const size = 166 + entries.reduce((n, e) => n + 4 + e.value.length, 0) + 16;
  const buf = Buffer.alloc(size);
  buf[165] = 1; // AccountType::Mint
  let off = 166;
  for (const e of entries) {
    buf.writeUInt16LE(e.type, off);
    buf.writeUInt16LE(e.value.length, off + 2);
    e.value.copy(buf, off + 4);
    off += 4 + e.value.length;
  }
  return buf;
}

test('parses TransferFeeConfig entry', () => {
  const data = mintAccountWith([{ type: 1, value: Buffer.alloc(108) }]);
  const entries = parseTlvExtensions(data);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].type, 1);
  assert.equal(entries[0].length, 108);
  assert.equal(entries[0].offset, 166);
});

test('parses multiple entries in order', () => {
  const data = mintAccountWith([
    { type: 1, value: Buffer.alloc(108) },
    { type: 14, value: Buffer.alloc(64) },
    { type: 12, value: Buffer.alloc(32) },
  ]);
  assert.deepEqual(parseTlvExtensions(data).map(e => e.type), [1, 14, 12]);
});

test('stops at Uninitialized terminator', () => {
  const data = mintAccountWith([{ type: 9, value: Buffer.alloc(0) }]);
  assert.equal(parseTlvExtensions(data).length, 1);
});

test('rejects length that overruns the account', () => {
  const buf = Buffer.alloc(200);
  buf[165] = 1;
  buf.writeUInt16LE(1, 166);
  buf.writeUInt16LE(9999, 168);
  assert.throws(() => parseTlvExtensions(buf), /claims 9999 bytes/);
});

test('base mint without extensions returns empty', () => {
  assert.deepEqual(parseTlvExtensions(Buffer.alloc(82)), []);
});
