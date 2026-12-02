// 像素块图案实验：把图标画在 5×5 逻辑格上再放大 2 倍（10×10），验证「块状图标」是否像马赛克一样可传播唯一解。
// 用法：node tools/probe-pixel-icons.mjs
import { cluesFor, countSolutions, fromPattern, fingerprint } from '../src/types/nonogram.mjs';

const MASKS = {
  heart: [
    '01010',
    '11111',
    '11111',
    '01110',
    '00100',
  ],
  house: [
    '00100',
    '01110',
    '11111',
    '01110',
    '01110',
  ],
  arrow: [
    '00100',
    '01110',
    '11111',
    '00100',
    '00100',
  ],
  star: [
    '00100',
    '11111',
    '01110',
    '00100',
    '00100',
  ],
  tree: [
    '00100',
    '01110',
    '11111',
    '00100',
    '00100',
  ],
  ring: [
    '01110',
    '11011',
    '11011',
    '11011',
    '01110',
  ],
  cross: [
    '00100',
    '00100',
    '11111',
    '00100',
    '00100',
  ],
  diamond: [
    '00100',
    '01110',
    '11111',
    '01110',
    '00100',
  ],
  key: [
    '01100',
    '01100',
    '00111',
    '00010',
    '00010',
  ],
  cup: [
    '11110',
    '10010',
    '10010',
    '11110',
    '01100',
  ],
};

const size = 10;
const scale = 2;
const rowsOut = [];
for (const [name, mask] of Object.entries(MASKS)) {
  const cells = new Array(size * size).fill(0);
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (mask[r][c] !== '1') continue;
      for (let dr = 0; dr < scale; dr++) for (let dc = 0; dc < scale; dc++) cells[(r * scale + dr) * size + c * scale + dc] = 1;
    }
  }
  const pattern = { family: `pixel-${name}`, label: `像素-${name}`, cells, fillRatio: cells.reduce((a, b) => a + b, 0) / cells.length };
  const g = fromPattern(pattern, { rows: size, cols: size });
  const clues = cluesFor(cells, size, size);
  const puzzle = { rows: size, cols: size, rowClues: clues.rowClues, colClues: clues.colClues, meta: {} };
  const c = countSolutions(puzzle, { limit: 2, nodeCap: 20000 });
  rowsOut.push({ name, propagate: !!g, unique: c.count === 1 && c.exhausted, tier: g ? g.tier : '-', fill: pattern.fillRatio.toFixed(2), hash: fingerprint({ rows: size, cols: size, cells }) });
}

for (const r of rowsOut) console.log(`${r.name.padEnd(9, ' ')} propagate ${r.propagate ? 'Y' : 'N'} unique ${r.unique ? 'Y' : 'N'} tier ${r.tier} fill ${r.fill}`);
const ok = rowsOut.filter((r) => r.propagate).length;
console.log(`可传播 ${ok}/${rowsOut.length}；互不相同指纹 ${new Set(rowsOut.map((r) => r.hash)).size}`);
