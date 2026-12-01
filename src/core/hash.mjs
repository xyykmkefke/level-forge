// 可复算哈希：所有结论都靠字符串 → sha256，同输入同输出。
import { createHash } from 'node:crypto';

export function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(value[k])).join(',') + '}';
}

export function hashTagged(text) {
  return 'sha256:' + sha256(text);
}

export function shortHex(hash, n = 12) {
  return String(hash).replace(/^sha256:/, '').slice(0, n);
}
