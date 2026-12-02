// 供给口径实验：如果数织允许「求解器计数唯一」而不要求「传播唯一」，非马赛克族能多出多少可发布题？
// 用法：node tools/probe-count-unique.mjs [--samples 60] [--size 10]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { cluesFor, countSolutions, fromPattern, fingerprint } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, FAMILY_LABELS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? args[i + 1] : d;
};
const N = Number(opt('samples', 60));
const size = Number(opt('size', 10));

const rowsOut = [];
for (const family of FAMILY_IDS) {
  let prop = 0;
  let unique = 0;
  let checked = 0;
  for (let i = 0; i < N; i++) {
    const pattern = samplePattern(mulberry32(seedFromString(`count-${family}-${i}`)), { rows: size, cols: size, family });
    if (!pattern) continue;
    checked++;
    if (fromPattern(pattern, { rows: size, cols: size })) prop++;
    const clues = cluesFor(pattern.cells, size, size);
    const puzzle = { rows: size, cols: size, rowClues: clues.rowClues, colClues: clues.colClues, meta: {} };
    const c = countSolutions(puzzle, { limit: 2, nodeCap: 20000 });
    if (c.count === 1 && c.exhausted) unique++;
  }
  rowsOut.push({ family, label: FAMILY_LABELS[family], size, samples: checked, propagate: prop, unique });
}

console.log(`尺寸 ${size}×${size}，每族 ${N} 次采样；propagate = 现有无猜口径可解，unique = 计数唯一解`);
for (const r of rowsOut.sort((a, b) => b.unique - a.unique)) {
  console.log(`${r.label.padEnd(10, ' ')} ${r.family.padEnd(14, ' ')} propagate ${String(r.propagate).padStart(3)}  unique ${String(r.unique).padStart(3)} / ${r.samples}`);
}
const totalProp = rowsOut.reduce((a, r) => a + r.propagate, 0);
const totalUnique = rowsOut.reduce((a, r) => a + r.unique, 0);
console.log(`合计：propagate ${totalProp}，unique ${totalUnique}（若按计数唯一口径，供给放大 ${(totalUnique / Math.max(1, totalProp)).toFixed(1)}×）`);

const out = path.join(ROOT, 'docs', `计数唯一供给-${size}x${size}-${N}.csv`);
const header = 'family,label,size,samples,propagate,unique';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, [header, ...rowsOut.map((r) => [r.family, r.label, r.size, r.samples, r.propagate, r.unique].join(','))].join('\n') + '\n', 'utf8');
console.log(`CSV: ${out}`);
