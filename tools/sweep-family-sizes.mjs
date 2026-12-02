// 图案族 × 尺寸扫描：同一批图案族在 10×10 / 12×12 / 15×15 上的可解率，用来判断「供给枯竭」是不是尺寸问题。
// 用法：node tools/sweep-family-sizes.mjs [--samples 40] [--sizes 10,12,15]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { fromPattern, fingerprint } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, FAMILY_LABELS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? args[i + 1] : d;
};
const N = Number(opt('samples', 40));
const sizes = String(opt('sizes', '10,12,15')).split(',').map(Number).filter(Boolean);

const rows = [];
for (const size of sizes) {
  for (const family of FAMILY_IDS) {
    const rng = mulberry32(seedFromString(`family-${family}`));
    let solvable = 0;
    let fill = 0;
    let dup = 0;
    const seen = new Set();
    const tiers = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0 };
    for (let i = 0; i < N; i++) {
      const pattern = samplePattern(rng, { rows: size, cols: size, family });
      fill += pattern.fillRatio;
      const key = fingerprint({ rows: size, cols: size, cells: pattern.cells });
      if (seen.has(key)) dup++;
      else seen.add(key);
      const built = fromPattern(pattern, { rows: size, cols: size });
      if (built) {
        solvable++;
        tiers[built.tier]++;
      }
    }
    rows.push({
      size,
      family,
      label: FAMILY_LABELS[family],
      samples: N,
      solvable,
      rate: Number((solvable / N).toFixed(3)),
      meanFill: Number((fill / N).toFixed(3)),
      dupRate: Number((dup / N).toFixed(3)),
      ...tiers,
    });
  }
}

const header = 'size,family,label,samples,solvable,rate,meanFill,dupRate,D1,D2,D3,D4,D5';
const lines = [header];
for (const r of rows) {
  lines.push([r.size, r.family, r.label, r.samples, r.solvable, r.rate, r.meanFill, r.dupRate, r.D1, r.D2, r.D3, r.D4, r.D5].join(','));
}
const out = path.join(ROOT, 'docs', `图案族尺寸扫描-${new Date().toISOString().slice(0, 10)}.csv`);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, lines.join('\n') + '\n', 'utf8');

for (const size of sizes) {
  const part = rows.filter((r) => r.size === size);
  const ok = part.filter((r) => r.rate >= 0.2);
  const total = part.reduce((a, r) => a + r.solvable, 0);
  console.log(`${size}×${size}：可解 ${total}/${part.length * N}（${(total / (part.length * N) * 100).toFixed(1)}%）；≥20% 的族 ${ok.length}/${part.length} → ${ok.map((r) => `${r.label}(${r.solvable}/${r.samples})`).join('、') || '无'}`);
}
console.log(`CSV: ${out}`);
