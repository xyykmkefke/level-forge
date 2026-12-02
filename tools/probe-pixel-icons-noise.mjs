// 像素图标 + 块级噪声：对称图标本身不满足传播唯一，试试用少量随机翻块打破对称性能不能救回。
// 用法：node tools/probe-pixel-icons-noise.mjs [--samples 40]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { cluesFor, countSolutions, fromPattern, fingerprint } from '../src/types/nonogram.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const N = Number((process.argv.find((a, i) => process.argv[i - 1] === '--samples') || 40));

const MASKS = {
  heart: ['01010', '11111', '11111', '01110', '00100'],
  house: ['00100', '01110', '11111', '01110', '01110'],
  arrow: ['00100', '01110', '11111', '00100', '00100'],
  key: ['01100', '01100', '00111', '00010', '00010'],
  cup: ['11110', '10010', '10010', '11110', '01100'],
};
const size = 10;
const scale = 2;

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

const out = [];
for (const [name, mask] of Object.entries(MASKS)) {
  for (const flips of [1, 2, 3]) {
    let solvable = 0;
    const kept = [];
    for (let i = 0; i < N; i++) {
      const rng = mulberry32(seedFromString(`pix-${name}-${flips}-${i}`));
      const grid = mask.map((row) => row.split('').map(Number));
      for (let k = 0; k < flips; k++) {
        const r = Math.floor(rng() * 5);
        const c = Math.floor(rng() * 5);
        grid[r][c] = grid[r][c] ? 0 : 1;
      }
      const cells = new Array(size * size).fill(0);
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) if (grid[r][c]) {
        for (let dr = 0; dr < scale; dr++) for (let dc = 0; dc < scale; dc++) cells[(r * scale + dr) * size + c * scale + dc] = 1;
      }
      const pattern = { family: `pixel-${name}`, label: `像素-${name}`, cells, fillRatio: cells.reduce((a, b) => a + b, 0) / cells.length };
      const g = fromPattern(pattern, { rows: size, cols: size });
      if (!g) continue;
      solvable++;
      const fp = fingerprint(g.solution);
      if (!kept.some((k2) => similarity(k2, fp) >= 0.8)) kept.push(fp);
    }
    out.push({ name, flips, samples: N, solvable, unique: kept.length });
  }
}

console.log('像素图标 + 随机翻块：可传播率 / 去重后产量');
for (const r of out) console.log(`${r.name.padEnd(7, ' ')} flips ${r.flips} 可解 ${String(r.solvable).padStart(3)}/${r.samples} unique ${r.unique}`);
const p = path.join(ROOT, 'docs', `像素图标噪声-${N}.csv`);
fs.mkdirSync(path.dirname(p), { recursive: true });
fs.writeFileSync(p, ['icon,flips,samples,solvable,unique', ...out.map((r) => [r.name, r.flips, r.samples, r.solvable, r.unique].join(','))].join('\n') + '\n', 'utf8');
console.log(`CSV: ${p}`);
