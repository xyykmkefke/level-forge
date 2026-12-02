// B 口径评估：设计图案欠定，靠「预标空格」（X）能不能压到唯一解？需要给玩家多少格提示？
// 用法：node tools/probe-givens.mjs [--samples 6] [--size 10]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { cluesFor, countSolutions, EMPTY } from '../src/types/nonogram.mjs';
import { samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const N = Number(opt('samples', 6));
const size = Number(opt('size', 10));
const fams = ['heart', 'star5', 'house', 'tree', 'arrow', 'ring', 'glyph', 'hanzi-wang'];

const out = [];
for (const family of fams) {
  let baseCounts = [];
  let needed = [];
  let revealed = [];
  for (let i = 0; i < N; i++) {
    const pat = samplePattern(mulberry32(seedFromString(`bz-${family}-${i}`)), { rows: size, cols: size, family });
    const clues = cluesFor(pat.cells, size, size);
    const puzzle = { rows: size, cols: size, rowClues: clues.rowClues, colClues: clues.colClues, meta: {} };
    const base = countSolutions(puzzle, { limit: 8, nodeCap: 500000 });
    baseCounts.push(base.exhausted ? base.count : '>8');
    const empties = [];
    pat.cells.forEach((v, idx) => { if (!v) empties.push(idx); });
    const cells = new Uint8Array(size * size);
    let k = 0;
    let hit = null;
    for (const idx of empties) {
      cells[idx] = EMPTY;
      k++;
      const r = countSolutions(puzzle, { limit: 8, nodeCap: 500000, cells });
      if (r.exhausted && r.count === 1) { hit = k; break; }
      if (r.count === 0) break; // 预标矛盾：说明这条路不可行
    }
    needed.push(hit ?? '—');
    revealed.push(Number(((typeof hit === 'number' ? hit : empties.length) / (size * size) * 100).toFixed(1)));
  }
  out.push({ family, base: baseCounts, needed, revealedPct: revealed });
}

console.log(`10×10，每族 ${N} 次；base = 原题多解数（上限 8），needed = 压到唯一解所需预标空格数`);
for (const r of out) {
  console.log(`${r.family.padEnd(12, ' ')} base ${r.base.join(',')}  needed ${r.needed.join(',')}  提示占比 ${r.revealedPct.join(',')}%`);
}
const p = path.join(ROOT, 'docs', `预标空格-${size}-${N}.csv`);
fs.mkdirSync(path.dirname(p), { recursive: true });
fs.writeFileSync(p, ['family,base_counts,needed,given_pct', ...out.map((r) => [r.family, `"${r.base.join(' ')}"`, `"${r.needed.join(' ')}"`, `"${r.revealedPct.join(' ')}"`].join(','))].join('\n') + '\n', 'utf8');
console.log(`CSV: ${p}`);
