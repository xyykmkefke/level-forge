// 数织（Nonogram）适配器：clue 生成 / 行传播求解器 / 唯一解计数 / 极小化 / 指标 / 渲染。
// 判定口径：传播到不动点且 UNKNOWN 归零 —— 这一步同时证明「唯一解」与「无需猜测」。
import { sha256, stableStringify, hashTagged } from '../core/hash.mjs';
import { mulberry32, seedFromString } from '../core/rng.mjs';
import { tierFor } from '../core/difficulty.mjs';
import { samplePattern } from './nonogram-patterns.mjs';
import { assertAdapter } from '../core/contract.mjs';

export const TYPE = 'nonogram';
export const SOLVER_VERSION = 'nonogram-solver/0.1.0';
export const UNKNOWN = 0;
export const FILLED = 1;
export const EMPTY = 2;

export const RULESET = Object.freeze({
  type: TYPE,
  clue: 'run-length',
  deduction: ['line-propagation'],
  completeness: 'sound-not-complete',
  cellStates: 3,
});

export const RULESET_HASH = hashTagged(stableStringify(RULESET));

// ---------- clue ----------

export function cluesFor(cells, rows, cols) {
  const rowClues = [];
  for (let r = 0; r < rows; r++) {
    const clue = [];
    let run = 0;
    for (let c = 0; c < cols; c++) {
      if (cells[r * cols + c] === 1) run++;
      else if (run) {
        clue.push(run);
        run = 0;
      }
    }
    if (run) clue.push(run);
    rowClues.push(clue);
  }
  const colClues = [];
  for (let c = 0; c < cols; c++) {
    const clue = [];
    let run = 0;
    for (let r = 0; r < rows; r++) {
      if (cells[r * cols + c] === 1) run++;
      else if (run) {
        clue.push(run);
        run = 0;
      }
    }
    if (run) clue.push(run);
    colClues.push(clue);
  }
  return { rowClues, colClues };
}

export function clueCount(puzzle) {
  return puzzle.rowClues.reduce((a, b) => a + b.length, 0) + puzzle.colClues.reduce((a, b) => a + b.length, 0);
}

// ---------- 单行推理 ----------

/**
 * 对一行求「必然填 / 必然空」。做法：前缀贪心给出每块的最早起点，后缀贪心给出最晚起点。
 * 两者是必要条件的松弛，因此推导 sound（不会推出错格），但不一定 complete。
 * 返回 { filled:[], empty:[], contradiction:bool }
 */
// 可行性 DP：dp[i][p] = 第 i..k-1 块能否放进 [p, n) 且覆盖该区间内所有实心格。
function buildDP(state, blocks) {
  const n = state.length;
  const k = blocks.length;
  const dp = Array.from({ length: k + 1 }, () => new Uint8Array(n + 2));
  dp[k][n + 1] = 1; // 无剩余块、无剩余格子：可行（块贴到末格时用得到）
  for (let p = n; p >= 0; p--) dp[k][p] = dp[k][p + 1] && state[p] !== FILLED ? 1 : 0;
  for (let i = k - 1; i >= 0; i--) {
    const len = blocks[i];
    for (let p = n; p >= 0; p--) {
      let ok = 0;
      let clean = true;
      for (let s = p; s + len <= n; s++) {
        if (s > p && state[s - 1] === FILLED) {
          clean = false; // 缺口里出现实心格，再右移也盖不住
          break;
        }
        let blockOk = true;
        for (let c = s; c < s + len; c++) {
          if (state[c] === EMPTY) {
            blockOk = false;
            break;
          }
        }
        if (blockOk) {
          const np = s + len + 1;
          if (np <= n + 1 && dp[i + 1][np]) {
            ok = 1;
            break;
          }
        }
      }
      dp[i][p] = ok;
    }
  }
  return dp;
}

// 最左可行摆法：每块取「在剩余块仍可放」前提下的最早起点。
function greedyLeft(state, blocks, dp) {
  const n = state.length;
  const k = blocks.length;
  const starts = new Array(k);
  let p = 0;
  for (let i = 0; i < k; i++) {
    const len = blocks[i];
    let found = -1;
    for (let s = p; s + len <= n; s++) {
      if (s > p && state[s - 1] === FILLED) break;
      let blockOk = true;
      for (let c = s; c < s + len; c++) {
        if (state[c] === EMPTY) {
          blockOk = false;
          break;
        }
      }
      if (blockOk && dp[i + 1][s + len + 1]) {
        found = s;
        break;
      }
    }
    if (found < 0) return null;
    starts[i] = found;
    p = found + len + 1;
  }
  return starts;
}

/**
 * 对一行求「必然填 / 必然空」：用可行性 DP 求最左/最右可行摆法，
 * 两块极值摆法的交叠即必填，任何摆法都覆盖不到的格子即必空。
 * 推导 sound（不会推错格），linePropagation 层次上接近 complete。
 */
export function lineDeduce(state, blocks) {
  const n = state.length;
  const k = blocks.length;
  if (k === 0) {
    for (let i = 0; i < n; i++) if (state[i] === FILLED) return { contradiction: true, filled: [], empty: [] };
    const empty = [];
    for (let i = 0; i < n; i++) empty.push(i);
    return { contradiction: false, filled: [], empty };
  }

  const dp = buildDP(state, blocks);
  if (!dp[0][0]) return { contradiction: true, filled: [], empty: [] };
  const earliest = greedyLeft(state, blocks, dp);
  if (!earliest) return { contradiction: true, filled: [], empty: [] };

  const revState = state.slice().reverse();
  const revBlocks = blocks.slice().reverse();
  const rev = greedyLeft(revState, revBlocks, buildDP(revState, revBlocks));
  if (!rev) return { contradiction: true, filled: [], empty: [] };
  const latest = new Array(k);
  for (let i = 0; i < k; i++) {
    const j = k - 1 - i;
    latest[i] = n - (rev[j] + blocks[i]);
  }

  for (let i = 0; i < k; i++) {
    if (earliest[i] > latest[i]) return { contradiction: true, filled: [], empty: [] };
  }

  const covered = new Uint8Array(n);
  for (let i = 0; i < k; i++) {
    const lo = earliest[i];
    const hi = latest[i] + blocks[i] - 1;
    for (let c = lo; c <= hi; c++) covered[c] = 1;
  }

  const filled = [];
  const empty = [];
  for (let i = 0; i < k; i++) {
    const lo = latest[i];
    const hi = earliest[i] + blocks[i] - 1;
    for (let c = lo; c <= hi; c++) if (c >= 0 && c < n) filled.push(c);
  }
  for (let c = 0; c < n; c++) if (!covered[c]) empty.push(c);
  return { contradiction: false, filled: [...new Set(filled)], empty };
}

// ---------- 传播 ----------

export function propagate(puzzle, options = {}) {
  const { rows, cols, rowClues, colClues } = puzzle;
  const total = rows * cols;
  const cells = options.cells ? Uint8Array.from(options.cells) : new Uint8Array(total);
  const maxRounds = options.maxRounds ?? 128;
  let rounds = 0;
  let firstStepRatio = null;
  let contradiction = false;

  for (let round = 0; round < maxRounds; round++) {
    let changed = false;
    for (let r = 0; r < rows && !contradiction; r++) {
      const state = new Array(cols);
      for (let c = 0; c < cols; c++) state[c] = cells[r * cols + c];
      const res = lineDeduce(state, rowClues[r] || []);
      if (res.contradiction) {
        contradiction = true;
        break;
      }
      for (const c of res.filled) {
        const idx = r * cols + c;
        if (cells[idx] === EMPTY) {
          contradiction = true;
          break;
        }
        if (cells[idx] === UNKNOWN) {
          cells[idx] = FILLED;
          changed = true;
        }
      }
      if (contradiction) break;
      for (const c of res.empty) {
        const idx = r * cols + c;
        if (cells[idx] === FILLED) {
          contradiction = true;
          break;
        }
        if (cells[idx] === UNKNOWN) {
          cells[idx] = EMPTY;
          changed = true;
        }
      }
    }
    if (contradiction) break;

    for (let c = 0; c < cols && !contradiction; c++) {
      const state = new Array(rows);
      for (let r = 0; r < rows; r++) state[r] = cells[r * cols + c];
      const res = lineDeduce(state, colClues[c] || []);
      if (res.contradiction) {
        contradiction = true;
        break;
      }
      for (const r of res.filled) {
        const idx = r * cols + c;
        if (cells[idx] === EMPTY) {
          contradiction = true;
          break;
        }
        if (cells[idx] === UNKNOWN) {
          cells[idx] = FILLED;
          changed = true;
        }
      }
      if (contradiction) break;
      for (const r of res.empty) {
        const idx = r * cols + c;
        if (cells[idx] === FILLED) {
          contradiction = true;
          break;
        }
        if (cells[idx] === UNKNOWN) {
          cells[idx] = EMPTY;
          changed = true;
        }
      }
    }
    if (contradiction) break;
    if (!changed) break;
    rounds++;
    if (round === 0) {
      let determined = 0;
      for (let i = 0; i < total; i++) if (cells[i] !== UNKNOWN) determined++;
      firstStepRatio = determined / total;
    }
  }

  let unknown = 0;
  for (let i = 0; i < total; i++) if (cells[i] === UNKNOWN) unknown++;
  return {
    cells,
    solution: !contradiction && unknown === 0 ? { rows, cols, cells } : null,
    solved: !contradiction && unknown === 0,
    contradiction,
    unknown,
    determined: total - unknown,
    rounds,
    firstStepRatio,
  };
}

// ---------- 唯一解计数 ----------

export function countSolutions(puzzle, options = {}) {
  const limit = options.limit ?? 2;
  const nodeCap = options.nodeCap ?? 20000;
  const total = puzzle.rows * puzzle.cols;
  let count = 0;
  let nodes = 0;
  let exhausted = true;

  const dfs = (startCells) => {
    if (count >= limit) return;
    if (nodes >= nodeCap) {
      exhausted = false;
      return;
    }
    nodes++;
    const res = propagate(puzzle, { cells: startCells });
    if (res.contradiction) return;
    if (res.solved) {
      count++;
      return;
    }
    let idx = -1;
    for (let i = 0; i < total; i++) {
      if (res.cells[i] === UNKNOWN) {
        idx = i;
        break;
      }
    }
    if (idx < 0) {
      count++;
      return;
    }
    for (const v of [FILLED, EMPTY]) {
      const copy = Uint8Array.from(res.cells);
      copy[idx] = v;
      dfs(copy);
      if (count >= limit || !exhausted) return;
    }
  };

  dfs(options.cells ? Uint8Array.from(options.cells) : new Uint8Array(total));
  return { count, nodes, exhausted };
}

// ---------- 极小化 ----------

/**
 * 逐条删 clue：删后仍「传播可解且解与原解一致」才真删。
 * 注意必须比对解，不能只看可解——删多了会变成另一个谜题。
 */
export function minimize(puzzle, solution) {
  const target = fingerprint(solution);
  const rows = puzzle.rows;
  const cols = puzzle.cols;
  const rowClues = puzzle.rowClues.map((a) => a.slice());
  const colClues = puzzle.colClues.map((a) => a.slice());
  let attempts = 0;
  let removed = 0;

  const test = () => {
    const candidate = { rows, cols, rowClues, colClues, meta: puzzle.meta };
    const res = propagate(candidate);
    if (res.contradiction || !res.solved) return false;
    return fingerprint({ rows, cols, cells: res.cells }) === target;
  };

  for (const side of ['row', 'col']) {
    const lists = side === 'row' ? rowClues : colClues;
    for (let i = 0; i < lists.length; i++) {
      let j = 0;
      while (j < lists[i].length) {
        attempts++;
        const saved = lists[i].splice(j, 1)[0];
        if (test()) removed++;
        else {
          lists[i].splice(j, 0, saved);
          j++;
        }
      }
    }
  }

  return {
    puzzle: { rows, cols, rowClues, colClues, meta: puzzle.meta },
    attempts,
    removed,
  };
}

// ---------- 指标 ----------

export function metrics(puzzle, solution) {
  const res = propagate(puzzle);
  const same = solution ? fingerprint({ rows: puzzle.rows, cols: puzzle.cols, cells: res.cells }) === fingerprint(solution) : true;
  return {
    rounds: res.rounds,
    backtracks: 0,
    maxDepth: 0,
    firstStepRatio: Number((res.firstStepRatio ?? 0).toFixed(4)),
    unknownAtFixpoint: res.unknown,
    clueCount: clueCount(puzzle),
    solvedByPropagation: res.solved,
    matchesTarget: same,
  };
}

// ---------- 渲染 / 指纹 ----------

export function fingerprint(solution) {
  const { rows, cols, cells } = solution;
  const lines = [];
  for (let r = 0; r < rows; r++) {
    let s = '';
    for (let c = 0; c < cols; c++) s += cells[r * cols + c] === 1 ? '#' : '.';
    lines.push(s);
  }
  return lines.join('\n');
}

export function hashSolution(solution) {
  return hashTagged(`nonogram|${solution.rows}x${solution.cols}|${fingerprint(solution)}`);
}

export function render(puzzle, options = {}) {
  const { rows, cols, rowClues, colClues } = puzzle;
  const solution = options.solution ?? null;
  const width = Math.max(...rowClues.map((c) => c.join(' ').length), 3);
  const colLines = [];
  const maxColClueLen = Math.max(...colClues.map((c) => c.length), 1);
  for (let depth = 0; depth < maxColClueLen; depth++) {
    let line = ' '.repeat(width + 1);
    for (let c = 0; c < cols; c++) {
      const clue = colClues[c];
      const offset = maxColClueLen - clue.length;
      const v = depth >= offset ? clue[depth - offset] : 0;
      line += (v ? String(v) : '·').padStart(2, ' ');
    }
    colLines.push(line);
  }
  const body = [];
  for (let r = 0; r < rows; r++) {
    let line = rowClues[r].join(' ').padStart(width) + ' ';
    for (let c = 0; c < cols; c++) {
      if (!solution) line += ' ?';
      else line += solution.cells[r * cols + c] === 1 ? ' █' : ' ·';
    }
    body.push(line);
  }
  return { ascii: [...colLines, ...body].join('\n') };
}

// ---------- 生成 ----------

// 由一张图案直接出一关：clue → 传播校验 → 极小化 → 指标。失败返回 null。
export function fromPattern(pattern, options = {}) {
  const rows = options.rows ?? 15;
  const cols = options.cols ?? 15;
  const solution = { rows, cols, cells: pattern.cells.slice() };
  const clues = cluesFor(pattern.cells, rows, cols);
  const puzzle = {
    rows,
    cols,
    rowClues: clues.rowClues,
    colClues: clues.colClues,
    meta: { pattern: pattern.family, label: pattern.label, fillRatio: Number(pattern.fillRatio.toFixed(3)) },
  };
  const res = propagate(puzzle);
  if (res.contradiction || !res.solved) return null;
  if (fingerprint({ rows, cols, cells: res.cells }) !== fingerprint(solution)) return null;

  let finalPuzzle = puzzle;
  let removed = 0;
  if (options.minimize !== false) {
    const m = minimize(puzzle, solution);
    finalPuzzle = m.puzzle;
    removed = m.removed;
    const after = propagate(finalPuzzle);
    if (after.contradiction || !after.solved) return null;
    if (fingerprint({ rows, cols, cells: after.cells }) !== fingerprint(solution)) return null;
  }
  const mm = metrics(finalPuzzle, solution);
  return {
    puzzle: finalPuzzle,
    solution,
    metrics: mm,
    tier: tierFor(mm),
    removedClues: removed,
    pattern,
  };
}

export function generate(options = {}) {
  const rows = options.rows ?? 15;
  const cols = options.cols ?? 15;
  const attempts = options.attempts ?? 300;
  const rng = mulberry32(typeof options.seed === 'number' ? options.seed : seedFromString(String(options.seed ?? 'nonogram')));
  const minFill = options.minFill ?? 0.15;
  const maxFill = options.maxFill ?? 0.68;

  for (let a = 0; a < attempts; a++) {
    const pattern = samplePattern(rng, { rows, cols, family: options.family ?? null });
    if (pattern.fillRatio < minFill || pattern.fillRatio > maxFill) continue;
    const solution = { rows, cols, cells: pattern.cells.slice() };
    const clues = cluesFor(pattern.cells, rows, cols);
    const puzzle = {
      rows,
      cols,
      rowClues: clues.rowClues,
      colClues: clues.colClues,
      meta: { pattern: pattern.family, label: pattern.label, fillRatio: Number(pattern.fillRatio.toFixed(3)) },
    };
    const res = propagate(puzzle);
    if (res.contradiction || !res.solved) continue;
    if (fingerprint({ rows, cols, cells: res.cells }) !== fingerprint(solution)) continue;

    let finalPuzzle = puzzle;
    let removed = 0;
    if (options.minimize !== false) {
      const m = minimize(puzzle, solution);
      finalPuzzle = m.puzzle;
      removed = m.removed;
    }
    const mm = metrics(finalPuzzle, solution);
    return {
      puzzle: finalPuzzle,
      solution,
      attemptsUsed: a + 1,
      pattern,
      removedClues: removed,
      metrics: mm,
      tier: tierFor(mm),
    };
  }
  return null;
}

export function packPuzzle(puzzle) {
  return {
    rows: puzzle.rows,
    cols: puzzle.cols,
    row_clues: puzzle.rowClues.map((a) => a.slice()),
    col_clues: puzzle.colClues.map((a) => a.slice()),
    pattern: puzzle.meta?.pattern ?? null,
    pattern_label: puzzle.meta?.label ?? null,
  };
}

export function unpackPuzzle(packed) {
  return {
    rows: packed.rows,
    cols: packed.cols,
    rowClues: packed.row_clues.map((a) => a.slice()),
    colClues: packed.col_clues.map((a) => a.slice()),
    meta: { pattern: packed.pattern, label: packed.pattern_label },
  };
}

export const capabilities = Object.freeze({
  uniqueness: 'propagate',
  noGuess: true,
  minimize: 'clue-deletion',
  minimizeReason: '线索是图案 run-length 的编码，试删必然改变解集，极小化在这里是空操作',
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
