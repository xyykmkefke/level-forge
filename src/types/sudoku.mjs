// 数独（基线类型）：唯一解 + 单候选推理（裸单 / 隐单 / 区块唯一），只用于验证接口对第三类成立，不打包发布。
import { hashTagged, stableStringify } from '../core/hash.mjs';
import { mulberry32, seedFromString } from '../core/rng.mjs';
import { tierFor } from '../core/difficulty.mjs';
import { assertAdapter } from '../core/contract.mjs';

export const TYPE = 'sudoku';
export const SOLVER_VERSION = 'sudoku-solver/0.1.0';
export const N = 9;

export const RULESET = Object.freeze({
  type: TYPE,
  clue: 'givens',
  deduction: ['naked-single', 'hidden-single', 'box-single'],
  completeness: 'sound-not-complete',
  cellStates: 10,
});

export const RULESET_HASH = hashTagged(stableStringify(RULESET));

const POPCOUNT = new Uint8Array(512);
for (let i = 1; i < 512; i++) POPCOUNT[i] = POPCOUNT[i >> 1] + (i & 1);
const BIT = (d) => 1 << (d - 1);

function rowOf(i) {
  return Math.floor(i / N);
}
function colOf(i) {
  return i % N;
}
function boxOf(i) {
  return Math.floor(rowOf(i) / 3) * 3 + Math.floor(colOf(i) / 3);
}
function peersOf(i) {
  const peers = [];
  const r = rowOf(i);
  const c = colOf(i);
  const br = Math.floor(r / 3) * 3;
  const bc = Math.floor(c / 3) * 3;
  for (let k = 0; k < N; k++) {
    peers.push(r * N + k);
    peers.push(k * N + c);
  }
  for (let dr = 0; dr < 3; dr++) for (let dc = 0; dc < 3; dc++) peers.push((br + dr) * N + bc + dc);
  return peers;
}
const PEERS = Array.from({ length: N * N }, (_, i) => [...new Set(peersOf(i))]);

export function candidates(grid) {
  const mask = new Array(81).fill(0);
  for (let i = 0; i < 81; i++) {
    if (grid[i]) continue;
    let m = 0x1ff;
    for (const p of PEERS[i]) if (grid[p]) m &= ~BIT(grid[p]);
    mask[i] = m;
  }
  return mask;
}

function contradiction(grid) {
  for (let i = 0; i < 81; i++) {
    if (!grid[i]) continue;
    for (const p of PEERS[i]) if (p > i && grid[p] === grid[i]) return true;
  }
  for (let i = 0; i < 81; i++) if (!grid[i]) {
    let m = 0x1ff;
    for (const p of PEERS[i]) if (grid[p]) m &= ~BIT(grid[p]);
    if (m === 0) return true;
  }
  return false;
}

// 单候选推理：一轮 = 一次「裸单 + 隐单」扫描；轮数即难度主指标。
export function humanSolve(grid, options = {}) {
  const cells = grid.slice();
  const maxRounds = options.maxRounds ?? 128;
  let rounds = 0;
  let firstStepRatio = null;
  let bad = false;
  const initialUnknown = cells.filter((v) => !v).length;

  for (let round = 0; round < maxRounds; round++) {
    if (contradiction(cells)) {
      bad = true;
      break;
    }
    const before = cells.filter((v) => v).length;

    // 裸单
    let mask = candidates(cells);
    for (let i = 0; i < 81; i++) {
      if (!cells[i] && mask[i] && POPCOUNT[mask[i]] === 1) cells[i] = Math.log2(mask[i]) + 1;
    }

    // 隐单（行 / 列 / 宫）
    mask = candidates(cells);
    for (let unit = 0; unit < 27; unit++) {
      const idxs = [];
      for (let k = 0; k < 9; k++) {
        if (unit < 9) idxs.push(unit * 9 + k);
        else if (unit < 18) idxs.push(k * 9 + (unit - 9));
        else {
          const br = Math.floor((unit - 18) / 3) * 3;
          const bc = ((unit - 18) % 3) * 3;
          idxs.push((br + Math.floor(k / 3)) * 9 + bc + (k % 3));
        }
      }
      for (let d = 1; d <= 9; d++) {
        let where = -1;
        let count = 0;
        let present = false;
        for (const i of idxs) {
          if (cells[i] === d) {
            present = true;
            break;
          }
          if (!cells[i] && mask[i] & BIT(d)) {
            count++;
            where = i;
          }
        }
        if (!present && count === 1 && !cells[where]) cells[where] = d;
      }
    }

    const after = cells.filter((v) => v).length;
    if (after === before) break;
    rounds++;
    if (round === 0 && initialUnknown > 0) {
      firstStepRatio = (after - (81 - initialUnknown)) / initialUnknown;
    }
  }

  const unknown = cells.filter((v) => !v).length;
  return {
    cells,
    solved: !bad && unknown === 0,
    solution: !bad && unknown === 0 ? cells : null,
    contradiction: bad,
    unknown,
    rounds,
    firstStepRatio,
  };
}

export function propagate(puzzle, options = {}) {
  return humanSolve(options.cells ? options.cells : puzzle.givens, options);
}

// 唯一解计数：位掩码 + MRV 回溯
export function countSolutions(puzzle, options = {}) {
  const limit = options.limit ?? 2;
  const nodeCap = options.nodeCap ?? 200000;
  let count = 0;
  let nodes = 0;
  let exhausted = true;
  const grid = (options.cells || puzzle.givens).slice();

  const dfs = () => {
    if (count >= limit) return;
    if (nodes >= nodeCap) {
      exhausted = false;
      return;
    }
    nodes++;
    let best = -1;
    let bestMask = 0;
    let bestCount = 10;
    const mask = candidates(grid);
    for (let i = 0; i < 81; i++) {
      if (grid[i]) continue;
      if (!mask[i]) return; // 矛盾
      const c = POPCOUNT[mask[i]];
      if (c < bestCount) {
        bestCount = c;
        best = i;
        bestMask = mask[i];
        if (c === 1) break;
      }
    }
    if (best < 0) {
      count++;
      return;
    }
    for (let d = 1; d <= 9; d++) {
      if (!(bestMask & BIT(d))) continue;
      grid[best] = d;
      dfs();
      grid[best] = 0;
      if (count >= limit || !exhausted) return;
    }
  };

  dfs();
  return { count, nodes, exhausted };
}

// ---------- 生成 ----------

function fillFull(rng) {
  const grid = new Array(81).fill(0);
  const dfs = (pos) => {
    if (pos === 81) return true;
    if (grid[pos]) return dfs(pos + 1);
    const mask = candidates(grid)[pos];
    const digits = [];
    for (let d = 1; d <= 9; d++) if (mask & BIT(d)) digits.push(d);
    for (let i = digits.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [digits[i], digits[j]] = [digits[j], digits[i]];
    }
    for (const d of digits) {
      grid[pos] = d;
      if (dfs(pos + 1)) return true;
      grid[pos] = 0;
    }
    return false;
  };
  dfs(0);
  return grid;
}

export function generate(options = {}) {
  const rng = mulberry32(typeof options.seed === 'number' ? options.seed : seedFromString(String(options.seed ?? 'sudoku')));
  const targetClues = options.targetClues ?? 28;
  const full = fillFull(rng);
  const givens = full.slice();
  const order = Array.from({ length: 81 }, (_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let clues = 81;
  let attempts = 0;
  for (const idx of order) {
    if (clues <= targetClues) break;
    attempts++;
    const saved = givens[idx];
    givens[idx] = 0;
    const uniq = countSolutions({ givens }, { limit: 2, nodeCap: 20000 });
    const human = humanSolve(givens);
    if (uniq.count !== 1 || !human.solved) {
      givens[idx] = saved;
    } else {
      clues--;
    }
  }

  const human = humanSolve(givens);
  const metrics = {
    rounds: human.rounds,
    backtracks: 0,
    maxDepth: 0,
    firstStepRatio: Number((human.firstStepRatio ?? 0).toFixed(4)),
    clueCount: clues,
    unknownAtFixpoint: human.unknown,
    solvedByPropagation: human.solved,
    matchesTarget: human.solved && human.cells.every((v, i) => v === full[i]),
  };
  return {
    puzzle: { givens, size: 9 },
    solution: full,
    metrics,
    tier: tierFor(metrics),
    clues,
    attempts,
  };
}

// 极小化：逐格试删 givens，删后仍「唯一解 + 单候选可解」才真删。
export function minimize(puzzle) {
  const givens = puzzle.givens.slice();
  let attempts = 0;
  let removed = 0;
  for (let i = 0; i < 81; i++) {
    if (!givens[i]) continue;
    attempts++;
    const saved = givens[i];
    givens[i] = 0;
    const uniq = countSolutions({ givens }, { limit: 2, nodeCap: 20000 });
    const human = humanSolve(givens);
    if (uniq.count === 1 && human.solved) removed++;
    else givens[i] = saved;
  }
  return { puzzle: { size: 9, givens }, attempts, removed };
}

export function metrics(puzzle) {
  const human = humanSolve(puzzle.givens);
  return {
    rounds: human.rounds,
    backtracks: 0,
    maxDepth: 0,
    firstStepRatio: Number((human.firstStepRatio ?? 0).toFixed(4)),
    clueCount: puzzle.givens.filter((v) => v).length,
    unknownAtFixpoint: human.unknown,
    solvedByPropagation: human.solved,
  };
}

export function packPuzzle(puzzle) {
  return { size: 9, givens: puzzle.givens.slice() };
}

export function unpackPuzzle(packed) {
  return { size: 9, givens: packed.givens.slice() };
}

export function fingerprint(solution) {
  return solution.join('');
}

export function hashSolution(solution) {
  return hashTagged(`sudoku|9x9|${fingerprint(solution)}`);
}

export function render(puzzle, options = {}) {
  const grid = options.solution && options.solution.cells ? options.solution.cells : options.solution || puzzle.givens;
  const lines = [];
  for (let r = 0; r < 9; r++) {
    if (r % 3 === 0) lines.push('+-------+-------+-------+');
    let line = '|';
    for (let c = 0; c < 9; c++) {
      line += ' ' + (grid[r * 9 + c] || '·');
      if (c % 3 === 2) line += ' |';
    }
    lines.push(line);
  }
  lines.push('+-------+-------+-------+');
  return { ascii: lines.join('\n') };
}

export const capabilities = Object.freeze({
  uniqueness: 'solver-count',
  noGuess: true,
  minimize: 'clue-deletion',
});

export const adapter = assertAdapter({
  type: TYPE,
  solverVersion: SOLVER_VERSION,
  rulesetHash: RULESET_HASH,
  capabilities,
  generate,
  propagate,
  countSolutions,
  minimize,
  metrics,
  packPuzzle,
  unpackPuzzle,
  fingerprint,
  hashSolution,
  render,
});
