// Offline parity with the supported address inputs. No account, key, provider
// or transaction dependency. Prefix is explicit even within the Cosmos family.
import { bech32, base58check } from '@scure/base';
import { keccak_256 } from '@noble/hashes/sha3';
import { sha256 } from '@noble/hashes/sha256';
import { requireSample, verify } from './model.mjs';

const tron = base58check(sha256);
export function checksumEvm(hex) {
  const lower = hex.toLowerCase();
  const digits = Buffer.from(keccak_256(new TextEncoder().encode(lower))).toString('hex');
  return '0x' + Array.from(lower, (ch,i) => digits[i] >= '8' ? ch.toUpperCase() : ch).join('');
}

export function encodeRecipient({chain, prefix}, bytes) {
  if (chain === 'cosmos') return bech32.encode(prefix, bech32.toWords(bytes));
  if (chain === 'tron') return tron.encode(Uint8Array.of(0x41, ...bytes));
  if (chain === 'evm') return '0x' + Buffer.from(bytes).toString('hex');
  throw Error('未知的收款地址类型');
}

// Format only. Self-transfer policy and UI availability are separate checks.
export function normalizeRecipient({chain, prefix}, value) {
  requireSample(['evm','cosmos','tron'].includes(chain) &&
    (chain !== 'cosmos' || /^[a-z]+$/.test(prefix ?? '')), '缺少链或地址前缀');
  if (typeof value !== 'string' || !value || value.length > 90) return null;
  if (chain === 'evm') {
    const hex = value.replace(/^0x/, '');
    if (!/^[0-9a-fA-F]{40}$/.test(hex)) return null;
    const mixed = /[a-f]/.test(hex) && /[A-F]/.test(hex);
    if (mixed && checksumEvm(hex) !== '0x' + hex) return null;
    return '0x' + hex.toLowerCase();
  }
  if (chain === 'cosmos') {
    try {
      const decoded = bech32.decode(value);
      return decoded.prefix === prefix && bech32.fromWords(decoded.words).length === 20 ? value : null;
    } catch { return null; }
  }
  if (/^41[0-9a-fA-F]{40}$/.test(value)) return tron.encode(Buffer.from(value,'hex'));
  if (value.length !== 34 || !value.startsWith('T')) return null;
  try {
    const bytes = tron.decode(value);
    return bytes.length === 21 && bytes[0] === 0x41 ? value : null;
  } catch { return null; }
}

// A missing reading is different from an explicitly observed absent Memo row.
export function verifyRecipient(actual, expected) {
  for (const key of ['from','to']) {
    requireSample(typeof expected?.[key] === 'string' && expected[key] &&
      typeof actual?.[key] === 'string' && actual[key] && !/…|\.\.\.|\*/.test(actual[key]),
    '缺少完整收付地址 ' + key);
    verify(actual[key] === expected[key], '完整收付地址与当前输入不符 ' + key);
  }
  requireSample(typeof expected.memo === 'string' && typeof actual.memo === 'string', '备注读数不足');
  verify(actual.memo === expected.memo, '预览备注与当前输入不符');
}
