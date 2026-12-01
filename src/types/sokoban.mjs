// 推箱子（Sokoban）：搜索型谜题的适配器。口径与数织不同——
// 唯一性 = 「最短推法序列唯一」；无「无猜可解」概念（立项 §1.4：搜索型与非搜索型 oracle 不同）。
import { hashTagged, stableStringify } from '../core/hash.mjs';
import { mulberry32, seedFromString } from '../core/rng.mjs';
import { assertAdapter } from '../core/contract.mjs';

export const TYPE = 'sokoban';
export const SOLVER_VERSION = 'sokoban-solver/0.1.0';

export const RULESET = Object.freeze({
  type: TYPE,
  clue: 'map',
  search: 'push-bfs',
  deadlock: 'static-pull-table',
  uniqueness: 'shortest-plan-count',
});

export const RULESET_HASH = hashTagged(stableStringify(RULESET));

const DIRS = [
  [-1, 0, 'U'],
  [1, 0, 'D'],
  [0, -1, 'L'],
  [0, 1, 'R'],
];

// ---------- 地图解析 ----------

export function parseMap(lines) {
  const rows = lines.length;
  const cols = Math.max(...lines.map((l) => l.length));
  const floor = new Uint8Array(rows * cols);
  const goals = new Uint8Array(rows * cols);
  const boxes = [];
  let player = -1;
  for (let r = 0; r < rows; r++) {
    const line = lines[r].padEnd(cols, ' ');
    for (let c = 0; c < cols; c++) {
      const ch = line[c];
      const idx = r * cols + c;
      if (ch === '#') continue;
      floor[idx] = 1;
      if (ch === '.' || ch === '*' || ch === '+') goals[idx] = 1;
      if (ch === '$' || ch === '*') boxes.push(idx);
      if (ch === '@' || ch === '+') player = idx;
    }
  }
  boxes.sort((a, b) => a - b);
  return { rows, cols, floor, goals, boxes, player };
}

export function toMap(puzzle, state) {
  const boxes = state ? state.boxes : puzzle.boxes;
  const player = state ? state.player : puzzle.player;
  const boxSet = new Set(boxes);
  const lines = [];
  for (let r = 0; r < puzzle.rows; r++) {
    let line = '';
    for (let c = 0; c < puzzle.cols; c++) {
      const idx = r * puzzle.cols + c;
      if (!puzzle.floor[idx]) {
        line += '#';
        continue;
      }
      const isBox = boxSet.has(idx);
      const isGoal = puzzle.goals[idx] === 1;
      const isPlayer = idx === player;
      if (isBox && isGoal) line += '*';
      else if (isBox) line += '$';
      else if (isPlayer && isGoal) line += '+';
      else if (isPlayer) line += '@';
      else if (isGoal) line += '.';
      else line += ' ';
    }
    lines.push(line);
  }
  return lines;
}

// ---------- 静态死格表（忽略其它箱子） ----------

export function buildReachTable(puzzle) {
  const { rows, cols, floor, goals } = puzzle;
  const n = rows * cols;
  const reach = new Uint8Array(n);
  let changed = true;
  for (let i = 0; i < n; i++) if (goals[i]) reach[i] = 1;
  while (changed) {
    changed = false;
    for (let b = 0; b < n; b++) {
      if (reach[b] || !floor[b]) continue;
      const r = Math.floor(b / cols);
      const c = b % cols;
      for (const [dr, dc] of DIRS) {
        const dest = (r + dr) * cols + (c + dc);
        const behind = (r - dr) * cols + (c - dc);
        if (r + dr < 0 || r + dr >= rows || c + dc < 0 || c + dc >= cols) continue;
        if (r - dr < 0 || r - dr >= rows || c - dc < 0 || c - dc >= cols) continue;
        if (!floor[dest] || !floor[behind]) continue;
        if (reach[dest]) {
          reach[b] = 1;
          changed = true;
          break;
        }
      }
    }
  }
  return reach;
}

// ---------- 求解 ----------

function boxesKey(boxes) {
  return boxes.join(',');
}

function reachableRegion(puzzle, boxes, start) {
  const { rows, cols, floor } = puzzle;
  const n = rows * cols;
  const boxSet = new Set(boxes);
  const seen = new Uint8Array(n);
  const queue = [start];
  seen[start] = 1;
  let min = start;
  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur < min) min = cur;
    const r = Math.floor(cur / cols);
    const c = cur % cols;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
      const idx = nr * cols + nc;
      if (!floor[idx] || seen[idx] || boxSet.has(idx)) continue;
      seen[idx] = 1;
      queue.push(idx);
    }
  }
  return { seen, min };
}

/**
 * 最短推法搜索：每推一次算一步；玩家在箱子之间的走动用可达区域处理。
 * ways = 最短推法序列条数（>1 即「最短解不唯一」）。
 */
export function solve(puzzle, options = {}) {
  const maxNodes = options.maxNodes ?? 400000;
  const maxMs = options.maxMs ?? 3000;
  const countPlans = options.countPlans ?? false;
  const capWays = options.capWays ?? 2;
  const reachTable = buildReachTable(puzzle);
  const start = process.hrtime.bigint();

  const goalSet = new Set();
  for (let i = 0; i < puzzle.goals.length; i++) if (puzzle.goals[i]) goalSet.add(i);
  const isGoalState = (boxes) => boxes.every((b) => goalSet.has(b));

  const boxes0 = puzzle.boxes.slice();
  const region0 = reachableRegion(puzzle, boxes0, puzzle.player);
  const startKey = boxesKey(boxes0) + '#' + region0.min;
  const dist = new Map([[startKey, 0]]);
  const ways = new Map([[startKey, 1]]);
  const prev = new Map();
  const queue = [{ key: startKey, boxes: boxes0, player: puzzle.player, d: 0 }];
  let nodes = 0;
  let timedOut = false;
  let bestDist = Infinity;
  let bestKey = null;
  let totalWays = 0;

  for (let head = 0; head < queue.length; head++) {
    const cur = queue[head];
    if (cur.d > bestDist) break;
    nodes++;
    if (nodes > maxNodes) {
      timedOut = true;
      break;
    }
    if ((nodes & 255) === 0 && Number(process.hrtime.bigint() - start) / 1e6 > maxMs) {
      timedOut = true;
      break;
    }
    if (isGoalState(cur.boxes)) {
      if (cur.d < bestDist) {
        bestDist = cur.d;
        bestKey = cur.key;
        totalWays = Math.min(capWays, ways.get(cur.key) || 1);
      } else if (cur.d === bestDist) {
        totalWays = Math.min(capWays, totalWays + (ways.get(cur.key) || 1));
      }
      continue;
    }
    const region = reachableRegion(puzzle, cur.boxes, cur.player);
    const boxSet = new Set(cur.boxes);
    for (const b of cur.boxes) {
      const r = Math.floor(b / puzzle.cols);
      const c = b % puzzle.cols;
      for (const [dr, dc, dir] of DIRS) {
        if (r + dr < 0 || r + dr >= puzzle.rows || c + dc < 0 || c + dc >= puzzle.cols) continue;
        if (r - dr < 0 || r - dr >= puzzle.rows || c - dc < 0 || c - dc >= puzzle.cols) continue;
        const behindIdx = (r - dr) * puzzle.cols + (c - dc);
        const destIdx = (r + dr) * puzzle.cols + (c + dc);
        if (!puzzle.floor[behindIdx] || !region.seen[behindIdx]) continue; // 玩家到不了箱子背后
        if (!puzzle.floor[destIdx] || boxSet.has(destIdx)) continue;
        if (!reachTable[destIdx]) continue; // 静态死格
        const nextBoxes = cur.boxes.filter((x) => x !== b).concat(destIdx).sort((x, y) => x - y);
        const nextPlayer = b;
        const nextRegion = reachableRegion(puzzle, nextBoxes, nextPlayer);
        const key = boxesKey(nextBoxes) + '#' + nextRegion.min;
        const nd = cur.d + 1;
        if (!dist.has(key)) {
          dist.set(key, nd);
          ways.set(key, ways.get(cur.key) || 1);
          prev.set(key, { prev: cur.key, box: b, dest: destIdx, dir });
          queue.push({ key, boxes: nextBoxes, player: nextPlayer, d: nd });
        } else if (dist.get(key) === nd && countPlans) {
          ways.set(key, Math.min(capWays, (ways.get(key) || 0) + (ways.get(cur.key) || 1)));
        }
      }
    }
  }

  const plan = [];
  if (bestKey && bestKey !== startKey) {
    let key = bestKey;
    while (key !== startKey) {
      const p = prev.get(key);
      if (!p) break;
      plan.push({ box: p.box, dest: p.dest, dir: p.dir });
      key = p.prev;
    }
    plan.reverse();
  }

  return {
    solvable: bestDist !== Infinity,
    pushes: bestDist === Infinity ? null : bestDist,
    ways: totalWays,
    nodes,
    ms: Number(process.hrtime.bigint() - start) / 1e6,
    timedOut,
    plan,
  };
}

// ---------- 生成（反向拉箱） ----------

function buildBoard(rng, rows, cols, wallDensity) {
  const floor = new Uint8Array(rows * cols);
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) floor[r * cols + c] = 1;
  if (wallDensity > 0) {
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        if (rng() < wallDensity) floor[r * cols + c] = 0;
      }
    }
  }
  return { rows, cols, floor };
}

// 单箱「推距」场：把箱子从某格推到任一目标点至少要推几次（忽略其它箱子与玩家绕行）。
// 反向 BFS：能从 p 推到 x，条件是 p 是地板、玩家能站到 p-d（即 p-d 是地板）。
function pushDistanceField(board, goals) {
  const n = board.rows * board.cols;
  const dist = new Array(n).fill(Infinity);
  const queue = [];
  for (let i = 0; i < n; i++) if (goals[i]) {
    dist[i] = 0;
    queue.push(i);
  }
  for (let head = 0; head < queue.length; head++) {
    const x = queue[head];
    const r = Math.floor(x / board.cols);
    const c = x % board.cols;
    for (const [dr, dc] of DIRS) {
      const pr = r - dr;
      const pc = c - dc;
      const br = r - 2 * dr;
      const bc = c - 2 * dc;
      if (pr < 0 || pr >= board.rows || pc < 0 || pc >= board.cols) continue;
      if (br < 0 || br >= board.rows || bc < 0 || bc >= board.cols) continue;
      const p = pr * board.cols + pc;
      const behind = br * board.cols + bc;
      if (!board.floor[p] || !board.floor[behind]) continue;
      if (dist[p] < Infinity) continue;
      dist[p] = dist[x] + 1;
      queue.push(p);
    }
  }
  return dist;
}

function pocketCells(board) {
  const pockets = [];
  for (let r = 1; r < board.rows - 1; r++) {
    for (let c = 1; c < board.cols - 1; c++) {
      const idx = r * board.cols + c;
      if (!board.floor[idx]) continue;
      let openNeighbors = 0;
      let onlyNeighbor = -1;
      for (const [dr, dc] of DIRS) {
        const nIdx = (r + dr) * board.cols + (c + dc);
        if (board.floor[nIdx]) {
          openNeighbors++;
          onlyNeighbor = nIdx;
        }
      }
      if (openNeighbors !== 1) continue;
      const nr = Math.floor(onlyNeighbor / board.cols);
      const nc = onlyNeighbor % board.cols;
      let secondRing = 0;
      for (const [dr, dc] of DIRS) {
        const rr = nr + dr;
        const cc = nc + dc;
        if (rr <= 0 || rr >= board.rows - 1 || cc <= 0 || cc >= board.cols - 1) continue;
        if (board.floor[rr * board.cols + cc]) secondRing++;
      }
      if (secondRing < 2) continue; // 只要「一格深的壁龛」，太长的走廊不行
      pockets.push(idx);
    }
  }
  return pockets;
}

function connectedFloor(board, cells) {
  if (!cells.length) return false;
  const seen = new Set([cells[0]]);
  const queue = [cells[0]];
  const n = board.rows * board.cols;
  while (queue.length) {
    const cur = queue.pop();
    const r = Math.floor(cur / board.cols);
    const c = cur % board.cols;
    for (const [dr, dc] of DIRS) {
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 0 || nr >= board.rows || nc < 0 || nc >= board.cols) continue;
      const idx = nr * board.cols + nc;
      if (!board.floor[idx] || seen.has(idx)) continue;
      seen.add(idx);
      queue.push(idx);
    }
  }
  return seen.size === cells.length;
}

export function generate(options = {}) {
  const rows = options.rows ?? 8;
  const cols = options.cols ?? 8;
  const boxCount = options.boxes ?? 2;
  const pulls = options.pulls ?? 60;
  const attempts = options.attempts ?? 200;
  const wallDensity = options.wallDensity ?? 0.14;
  const minPushes = options.minPushes ?? 10;
  const maxPushes = options.maxPushes ?? 60;
  const rng = mulberry32(typeof options.seed === 'number' ? options.seed : seedFromString(String(options.seed ?? 'sokoban')));

  const interior = [];
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) interior.push(r * cols + c);
  const stats = { attempts: 0, boardBad: 0, walkShort: 0, unsolvable: 0, notUnique: 0, pushRange: 0, accepted: 0, pushSamples: [] };

  for (let attempt = 0; attempt < attempts; attempt++) {
    stats.attempts++;
    const board = buildBoard(rng, rows, cols, wallDensity);
    const free = interior.filter((i) => board.floor[i]);
    if (free.length < boxCount * 2 + 6) { stats.boardBad++; continue; }
    if (!connectedFloor(board, free)) { stats.boardBad++; continue; }
    const goals = new Uint8Array(rows * cols);
    const shuffled = free.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const goalMode = options.goalMode ?? 'pocket';
    let goalCells;
    if (goalMode === 'pocket') {
      const pockets = pocketCells(board);
      if (pockets.length < boxCount) { stats.boardBad++; continue; }
      // 随机挑 boxCount 个壁龛当目标：箱子一旦归位就锁死，路线被地形强制，最短解更容易唯一
      for (let i = pockets.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [pockets[i], pockets[j]] = [pockets[j], pockets[i]];
      }
      goalCells = pockets.slice(0, boxCount);
    } else {
      goalCells = shuffled.slice(0, boxCount);
    }
    for (const g of goalCells) goals[g] = 1;
    const distToGoal = pushDistanceField(board, goals);

    let boxes = goalCells.slice().sort((a, b) => a - b);
    let player = shuffled[boxCount];
    const puzzleBase = { rows, cols, floor: board.floor, goals };
    const seenKeys = new Set([boxesKey(boxes) + '#' + player]);
    let steps = 0;
    for (; steps < pulls; steps++) {
      const boxSet = new Set(boxes);
      const region = reachableRegion(puzzleBase, boxes, player);
      const moves = [];
      for (const b of boxes) {
        const r = Math.floor(b / cols);
        const c = b % cols;
        for (const [dr, dc] of DIRS) {
          if (r + dr < 0 || r + dr >= rows || c + dc < 0 || c + dc >= cols) continue;
          if (r - dr < 0 || r - dr >= rows || c - dc < 0 || c - dc >= cols) continue;
          if (r - 2 * dr < 0 || r - 2 * dr >= rows || c - 2 * dc < 0 || c - 2 * dc >= cols) continue;
          const stand = (r - dr) * cols + (c - dc); // 玩家站的位置（箱子拉完落到这里）
          const back = (r - 2 * dr) * cols + (c - 2 * dc); // 玩家拉完后退到的位置
          if (!board.floor[stand] || !region.seen[stand]) continue;
          if (!board.floor[back] || boxSet.has(back)) continue;
          if (distToGoal[stand] <= distToGoal[b]) continue; // 每拉一步箱子都离目标更远，往返混步就没了
          const nextBoxes = boxes.filter((x) => x !== b).concat(stand).sort((x, y) => x - y);
          const nextKey = boxesKey(nextBoxes) + '#' + back;
          if (seenKeys.has(nextKey)) continue; // 禁止原路来回，否则最短推数永远只有 1–2
          moves.push({ b, stand, back, nextKey, nextBoxes });
        }
      }
      if (!moves.length) break;
      const pickMove = moves[Math.floor(rng() * moves.length)];
      boxes = pickMove.nextBoxes;
      player = pickMove.back;
      seenKeys.add(pickMove.nextKey);
    }
    if (steps < Math.max(4, Math.floor(minPushes * 0.4))) { stats.walkShort++; continue; }
    const puzzle = { rows, cols, floor: board.floor, goals, boxes, player };
    const res = solve(puzzle, { maxNodes: 200000, maxMs: 2000, countPlans: true });
    if (!res.solvable || res.timedOut) { stats.unsolvable++; continue; }
    if (res.ways !== 1) { stats.notUnique++; continue; }
    stats.pushSamples.push(res.pushes);
    if (res.pushes < minPushes || res.pushes > maxPushes) { stats.pushRange++; continue; }
    stats.accepted = 1;
    return {
      puzzle,
      solution: { board: toMap(puzzle), plan: res.plan, pushes: res.pushes },
      metrics: metricsOf(puzzle, res),
      tier: tierByPushes(res.pushes),
    };
  }
  if (options.debug) console.log(JSON.stringify(stats));
  return null;
}

// ---------- 难度（暂定口径：按最短推数分档，F2 再校准） ----------

export const PUSH_BANDS = Object.freeze([
  [8, 'D1'],
  [14, 'D2'],
  [24, 'D3'],
  [40, 'D4'],
  [Infinity, 'D5'],
]);

export function tierByPushes(pushes) {
  if (pushes == null) return null;
  for (const [limit, tier] of PUSH_BANDS) if (pushes <= limit) return tier;
  return 'D5';
}

function metricsOf(puzzle, res) {
  return {
    rounds: 0,
    backtracks: 0,
    firstStepRatio: 0,
    pushes: res.pushes,
    planWays: res.ways,
    nodes: res.nodes,
    boxes: puzzle.boxes.length,
    tier: tierByPushes(res.pushes),
  };
}

export function metrics(puzzle) {
  const res = solve(puzzle, { maxNodes: 200000, maxMs: 2000, countPlans: true });
  return metricsOf(puzzle, res);
}

export function propagate(puzzle) {
  const res = solve(puzzle, { maxNodes: 200000, maxMs: 2000, countPlans: true });
  const solved = res.solvable && !res.timedOut;
  return {
    cells: null,
    solution: solved ? { board: toMap(puzzle), plan: res.plan, pushes: res.pushes } : null,
    solved,
    contradiction: false,
    unknown: solved ? 0 : null,
    rounds: 0,
    firstStepRatio: 0,
    pushes: res.pushes,
  };
}

export function countSolutions(puzzle, options = {}) {
  const res = solve(puzzle, {
    maxNodes: options.nodeCap ?? 200000,
    maxMs: options.maxMs ?? 2000,
    countPlans: true,
    capWays: options.limit ?? 2,
  });
  return {
    count: res.solvable && !res.timedOut ? res.ways : 0,
    nodes: res.nodes,
    exhausted: !res.timedOut,
    pushes: res.pushes,
  };
}

// 推箱子不做「极小化」：地图即题面，删格子等于换关卡。
export function minimize(puzzle) {
  return { puzzle, attempts: 0, removed: 0 };
}

export function packPuzzle(puzzle) {
  return { rows: puzzle.rows, cols: puzzle.cols, map: toMap(puzzle) };
}

export function unpackPuzzle(packed) {
  return parseMap(packed.map);
}

export function fingerprint(solution) {
  return (solution.board || []).join('\n');
}

export function hashSolution(solution) {
  return hashTagged(`sokoban|${(solution.board || []).join('\n')}`);
}

export function render(puzzle, options = {}) {
  const lines = toMap(puzzle, options.state || null);
  return { ascii: lines.join('\n') };
}

export const capabilities = Object.freeze({
  uniqueness: 'plan-count',
  noGuess: false,
  minimize: false,
  noGuessReason: '搜索型谜题没有「传播到不动点」的概念（立项 §1.4：搜索型与非搜索型 oracle 不同）',
  minimizeReason: '地图即题面，删格子等于换关卡，不存在「冗余线索」',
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
