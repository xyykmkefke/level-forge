// 「证明不可解」打爆率复测：F1 里那个 5/24（20.8%）是在 12×12 四箱上量的，
// 而现在真正在产出的是 11×11 三箱。这个探针在两/三种配置上各抽一批随机局面，
// 用与 `forge verify` 相同的预算（默认 2 000 ms / 40 万节点）看打爆到底跟什么走。
// 用法：node tools/probe-unsat-blowup.mjs [--count 24] [--max-ms 2000] [--seed-offset 0]
import { solve } from '../src/types/sokoban.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
const count = Number(arg('count', 24));
const maxMs = Number(arg('max-ms', 2000));
const maxNodes = Number(arg('max-nodes', 400000));
const seedOffset = Number(arg('seed-offset', 0));
const wallDensity = Number(arg('wall-density', 0.14));

let seed = ((0x9e3779b9 ^ seedOffset) >>> 0) || 1;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  if (seed < 0) seed += 2147483648;
  return seed / 2147483648;
};

function randomBoard(rows, cols, boxCount) {
  const floor = new Uint8Array(rows * cols);
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      if (rand() < wallDensity) continue;
      floor[r * cols + c] = 1;
    }
  }
  // 去掉孤立的单格地板：它既不能站也不能推，只会制造无意义的「死局」
  const cells = [];
  for (let i = 0; i < floor.length; i++) {
    if (!floor[i]) continue;
    const r = Math.floor(i / cols), c = i % cols;
    let n = 0;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const rr = r + dr, cc = c + dc;
      if (rr >= 0 && rr < rows && cc >= 0 && cc < cols && floor[rr * cols + cc]) n++;
    }
    if (n > 0) cells.push(i);
  }
  const pick = (used) => {
    for (let tries = 0; tries < 200; tries++) {
      const idx = cells[Math.floor(rand() * cells.length)];
      if (!used.has(idx)) { used.add(idx); return idx; }
    }
    return null;
  };
  const used = new Set();
  const goals = new Uint8Array(rows * cols);
  const boxes = [];
  for (let k = 0; k < boxCount; k++) { const i = pick(used); if (i !== null) { goals[i] = 1; } }
  for (let k = 0; k < boxCount; k++) { const i = pick(used); if (i !== null) { boxes.push(i); } }
  const player = pick(used);
  if (boxes.length !== boxCount || goals.reduce((a, b) => a + b, 0) !== boxCount || player === null) return null;
  boxes.sort((a, b) => a - b);
  return { rows, cols, floor, goals, boxes, player };
}

const CONFIGS = [[10, 10, 2], [11, 11, 3], [12, 12, 4]];
const rows = [];
for (const [r, c, b] of CONFIGS) {
  const times = [];
  let blow = 0, solvable = 0;
  for (let i = 0; i < count; i++) {
    const puzzle = randomBoard(r, c, b);
    if (!puzzle) { continue; }
    const res = solve(puzzle, { maxMs, maxNodes, countPlans: false });
    times.push(res.ms);
    if (res.timedOut) blow++;
    if (res.solvable) solvable++;
  }
  times.sort((a, b) => a - b);
  const p50 = times[Math.floor(times.length * 0.5)] ?? null;
  const p95 = times[Math.min(times.length - 1, Math.floor(times.length * 0.95))] ?? null;
  rows.push({
    config: `${r}x${c} b${b}`,
    sampled: times.length,
    solvable,
    blowups: blow,
    blowup_rate: times.length ? Number((blow / times.length).toFixed(3)) : null,
    p50_ms: p50 === null ? null : Number(p50.toFixed(1)),
    p95_ms: p95 === null ? null : Number(p95.toFixed(1)),
    max_ms: times.length ? Number(times[times.length - 1].toFixed(1)) : null,
  });
  console.log(JSON.stringify(rows[rows.length - 1]));
}
console.log(JSON.stringify({ maxMs, maxNodes, wallDensity, count, seedOffset, rows }, null, 2));
