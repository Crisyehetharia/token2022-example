// Minimal Token-2022 TLV extension parser (read-only, for learning/audit).
// Layout: base mint = 82 bytes, padded with zeros to offset 165,
// byte 165 = AccountType (1 mint / 2 token account), then TLV entries
// from offset 166: type u16 LE, length u16 LE (value length, header not
// included), value. Type 0 (Uninitialized) ends the list.
// by alifuru

export const EXTENSION_NAMES = {
  0: 'Uninitialized',
  1: 'TransferFeeConfig',
  2: 'TransferFeeAmount',
  3: 'MintCloseAuthority',
  4: 'ConfidentialTransferMint',
  5: 'ConfidentialTransferAccount',
  6: 'DefaultAccountState',
  7: 'ImmutableOwner',
  8: 'MemoTransfer',
  9: 'NonTransferable',
  10: 'InterestBearingConfig',
  11: 'CpiGuard',
  12: 'PermanentDelegate',
  13: 'NonTransferableAccount',
  14: 'TransferHook',
  15: 'TransferHookAccount',
  16: 'MetadataPointer',
  17: 'TokenMetadata',
  18: 'GroupPointer',
  19: 'TokenGroup',
  20: 'GroupMemberPointer',
  21: 'TokenGroupMember',
  22: 'ConfidentialTransferFeeConfig',
  23: 'ConfidentialTransferFeeAmount',
  24: 'ScaledUiAmount',
  25: 'Pausable',
  26: 'PausableAccount',
};

const TLV_START = 166;

export function parseTlvExtensions(data) {
  if (!Buffer.isBuffer(data)) data = Buffer.from(data);
  if (data.length <= TLV_START) return [];
  const entries = [];
  let offset = TLV_START;
  while (offset + 4 <= data.length) {
    const type = data.readUInt16LE(offset);
    if (type === 0) break; // Uninitialized = end of list
    const length = data.readUInt16LE(offset + 2);
    const valueStart = offset + 4;
    if (valueStart + length > data.length) {
      throw new Error(
        `TLV entry type ${type} at ${offset} claims ${length} bytes, ` +
        `account only has ${data.length - valueStart} left`,
      );
    }
    entries.push({
      type,
      length,
      offset,
      value: data.subarray(valueStart, valueStart + length),
    });
    offset = valueStart + length;
  }
  return entries;
}
