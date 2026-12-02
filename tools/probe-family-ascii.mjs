// 打印某族某张采样图案的 15×15 目标位图（人眼先验可读性检查）
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { samplePattern } from '../src/types/nonogram-patterns.mjs';

const family = process.argv[2] ?? 'hanzi-kou';
const index = Number(process.argv[3] ?? 0);
const rows = 15;
const cols = 15;
const rng = mulberry32(seedFromString(`family-${family}`));
let pattern = null;
for (let i = 0; i <= index; i++) pattern = samplePattern(rng, { rows, cols, family });

const lines = [];
for (let r = 0; r < rows; r++) {
  let line = '';
  for (let c = 0; c < cols; c++) line += pattern.cells[r * cols + c] ? '#' : '.';
  lines.push(line);
}
console.log(lines.join('\n'));
console.log(JSON.stringify({ family, index, label: pattern.label, fillRatio: Number(pattern.fillRatio.toFixed(3)) }));
