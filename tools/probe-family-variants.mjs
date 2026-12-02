// 图案族「族内形变」实验：对比默认采样与 morph（加粗/变细/断笔）在固定尺寸下的可解率与去重后产量。
// 用法：node tools/probe-family-variants.mjs [--samples 1000] [--size 10] [--families hanzi-wang,hanzi-shan]
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { fromPattern, fingerprint } from '../src/types/nonogram.mjs';
import { FAMILY_LABELS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? args[i + 1] : d;
};
const N = Number(opt('samples', 1000));
const size = Number(opt('size', 10));
const families = String(opt('families', 'hanzi-wang,hanzi-shan,hanzi-ri,blob-mirrorX,mosaic')).split(',');

function similarity(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  if (la.length !== lb.length) return 0;
  let same = 0;
  let total = 0;
  for (let i = 0; i < la.length; i++) {
    if (la[i].length !== lb[i].length) return 0;
    for (let j = 0; j < la[i].length; j++) {
      total++;
      if (la[i][j] === lb[i][j]) same++;
    }
  }
  return total ? same / total : 0;
}

const rowsOut = [];
for (const family of families) {
  for (const mode of ['default', 'morph']) {
    let solvable = 0;
    const kept = [];
    for (let i = 0; i < N; i++) {
      const rng = mulberry32(seedFromString(`probe-${family}-${mode}-${i}`));
      const pattern = samplePattern(rng, { rows: size, cols: size, family, variant: mode === 'morph' ? 'morph' : null });
      if (!pattern) continue;
      const g = fromPattern(pattern, { rows: size, cols: size });
      if (!g) continue;
      solvable++;
      const fp = fingerprint(g.solution);
      if (!kept.some((k) => similarity(k, fp) >= 0.8)) kept.push(fp);
    }
    rowsOut.push({ family, label: FAMILY_LABELS[family], size, mode, samples: N, solvable, unique: kept.length });
  }
}

console.log(`尺寸 ${size}×${size}，每格 ${N} 次采样，unique 为 0.8 去重后产量`);
for (const r of rowsOut) {
  console.log(`${r.label.padEnd(10, ' ')} ${r.family.padEnd(14, ' ')} ${r.mode.padEnd(8, ' ')} 可解 ${String(r.solvable).padStart(4)}/${r.samples} unique ${String(r.unique).padStart(3)}`);
}
const out = path.join(ROOT, 'docs', `族内形变-${size}x${size}-${N}.csv`);
const header = 'family,label,size,mode,samples,solvable,unique';
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, [header, ...rowsOut.map((r) => [r.family, r.label, r.size, r.mode, r.samples, r.solvable, r.unique].join(',')), ''].join('\n'), 'utf8');
console.log(`CSV: ${out}`);
