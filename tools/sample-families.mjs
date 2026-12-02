// 图案族产出率：每族固定采样，记录可解率、平均填充率、完全重复率、难度分布。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { fromPattern, fingerprint } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, FAMILY_LABELS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = Number(process.env.SAMPLES ?? 40);
const rows = 15;
const cols = 15;

const rowsOut = [];
for (const family of FAMILY_IDS) {
  const rng = mulberry32(seedFromString(`family-${family}`));
  let solvable = 0;
  let fill = 0;
  let dup = 0;
  const seen = new Set();
  const tiers = { D1: 0, D2: 0, D3: 0, D4: 0, D5: 0 };
  for (let i = 0; i < N; i++) {
    const pattern = samplePattern(rng, { rows, cols, family });
    fill += pattern.fillRatio;
    const key = fingerprint({ rows, cols, cells: pattern.cells });
    if (seen.has(key)) dup++;
    else seen.add(key);
    const built = fromPattern(pattern, { rows, cols });
    if (built) {
      solvable++;
      tiers[built.tier]++;
    }
  }
  rowsOut.push({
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

const header = 'family,label,samples,solvable,rate,meanFill,dupRate,D1,D2,D3,D4,D5';
const lines = [header];
for (const r of rowsOut) {
  lines.push([r.family, r.label, r.samples, r.solvable, r.rate, r.meanFill, r.dupRate, r.D1, r.D2, r.D3, r.D4, r.D5].join(','));
}
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', '图案族产出率-2026-12-02.csv'), lines.join('\n') + '\n', 'utf8');

const ok = rowsOut.filter((r) => r.rate >= 0.2);
console.log(`族数 ${rowsOut.length}；可解率 ≥20% 的族：${ok.map((r) => `${r.label}(${r.solvable}/${r.samples})`).join('、') || '无'}`);
for (const r of rowsOut) console.log(`${r.label.padEnd(10, ' ')} ${r.family.padEnd(14, ' ')} ${String(r.solvable).padStart(3)}/${r.samples}  fill ${r.meanFill}  dup ${r.dupRate}  ${['D1', 'D2', 'D3', 'D4', 'D5'].map((t) => `${t}:${r[t]}`).join(' ')}`);
