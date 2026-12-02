// 把「族 + 序号」的采样样本渲染成可贴进文档的 ASCII（列线索竖排、行线索左对齐）
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { cluesFor, propagate, UNKNOWN } from '../src/types/nonogram.mjs';
import { samplePattern } from '../src/types/nonogram-patterns.mjs';

const family = process.argv[2] ?? 'heart';
const index = Number(process.argv[3] ?? 0);
const rows = 15;
const cols = 15;

const rng = mulberry32(seedFromString(`refute-${family}`));
let pattern = null;
for (let i = 0; i <= index; i++) pattern = samplePattern(rng, { rows, cols, family });
const puzzle = { rows, cols, ...cluesFor(pattern.cells, rows, cols) };
const state = propagate(puzzle);

const colClues = puzzle.colClues.map((c) => (c.length ? c.join(' ') : '0'));
const maxColDepth = Math.max(...puzzle.colClues.map((c) => c.length));
const rowClueWidth = Math.max(...puzzle.rowClues.map((c) => c.join(' ').length));

const lines = [];
for (let k = 0; k < maxColDepth; k++) {
  const cells = [];
  for (let c = 0; c < cols; c++) {
    const clue = puzzle.colClues[c];
    const pos = k - (maxColDepth - clue.length);
    cells.push(String(pos >= 0 ? clue[pos] : '').padStart(3));
  }
  lines.push(' '.repeat(rowClueWidth + 1) + cells.join(''));
}
for (let r = 0; r < rows; r++) {
  const clue = (puzzle.rowClues[r] ?? []).join(' ') || '0';
  const cells = [];
  for (let c = 0; c < cols; c++) {
    const v = state.cells[r * cols + c];
    cells.push(v === UNKNOWN ? '?' : v === 1 ? '#' : '.');
  }
  lines.push(clue.padStart(rowClueWidth) + ' ' + cells.join(' '));
}
console.log(lines.join('\n'));
console.log(JSON.stringify({ family, index, unknown: state.unknown, contradiction: state.contradiction }));
