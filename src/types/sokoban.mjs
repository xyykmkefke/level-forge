// 推箱子（Sokoban）：搜索型谜题的适配器。口径与数织不同——
// 唯一性 = 「最短推法的推箱动作集合唯一」（交错顺序不算不同解）；
// 无「无猜可解」概念、无「极小化」（立项 §1.4：搜索型与非搜索型 oracle 不同）。
import { hashTagged, stableStringify } from '../core/hash.mjs';
import { mulberry32, seedFromString } from '../core/rng.mjs';
import { assertAdapter } from '../core/contract.mjs';
import { makeBoard } from './sokoban-templates.mjs';

export const TYPE = 'sokoban';
export const SOLVER_VERSION = 'sokoban-solver/0.2.0';

export const RULESET = Object.freeze({
  type: TYPE,
  clue: 'map',
  search: 'push-bfs',
  deadlock: 'static-pull-table',
  uniqueness: 'plan-actions',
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

// ---------- 静态推距场 / 死格 ----------

// 把箱子从某格推到任一目标点至少要推几次（忽略其它箱子与玩家绕行）。
// 推不到位 = Infinity，等价于静态死格。
export function pushDistanceField(board, goals) {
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

export function buildReachTable(puzzle) {
  const dist = pushDistanceField(puzzle, puzzle.goals);
  const reach = new Uint8Array(puzzle.rows * puzzle.cols);
  for (let i = 0; i < dist.length; i++) if (dist[i] < Infinity) reach[i] = 1;
  return reach;
}

// ---------- 搜索 ----------

function boxesKey(boxes) {
  // 状态键轻量化：每个箱子位置编成一个字符（0x21 起），比 join(',') 少一半以上字符与拼接成本
  let key = '';
  for (const b of boxes) key += String.fromCharCode(0x21 + b);
  return key;
}

// 冻结死锁：箱子不在目标上，且四个推方向全都不可能——要么落点被堵，要么玩家站不到它背后。
// 阻挡只认「墙」和「已判定冻结的箱子」，并迭代到不动点；宁可少剪，不能剪错。
// 只要有一个箱子被冻死就整盘判死（它再也到不了目标）。
export function frozenDeadlock(puzzle, boxes) {
  const { rows, cols, floor } = puzzle;
  const wall = (r, c) => r < 0 || r >= rows || c < 0 || c >= cols || !floor[r * cols + c];
  const goalSet = new Set();
  for (let i = 0; i < puzzle.goals.length; i++) if (puzzle.goals[i]) goalSet.add(i);
  const frozen = new Set();

  for (let changed = true; changed; ) {
    changed = false;
    for (const b of boxes) {
      if (frozen.has(b) || goalSet.has(b)) continue;
      const r = Math.floor(b / cols);
      const c = b % cols;
      const blocked = (r2, c2) => (wall(r2, c2) ? true : frozen.has(r2 * cols + c2));
      let movable = false;
      for (const [dr, dc] of DIRS) {
        const destBlocked = blocked(r + dr, c + dc);
        const behindBlocked = blocked(r - dr, c - dc);
        if (!destBlocked && !behindBlocked) {
          movable = true;
          break;
        }
      }
      if (!movable) {
        frozen.add(b);
        changed = true;
      }
    }
  }
  return frozen.size > 0;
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

// 一次推箱的全部后继（玩家位置用「可达区域最小值」规范化，等价状态合并）
function successors(puzzle, reachTable, region, boxes, freeze = true) {
  const out = [];
  const boxSet = new Set(boxes);
  for (const b of boxes) {
    const r = Math.floor(b / puzzle.cols);
    const c = b % puzzle.cols;
    for (const [dr, dc, dir] of DIRS) {
      const br = r - dr;
      const bc = c - dc;
      const dr2 = r + dr;
      const dc2 = c + dc;
      if (br < 0 || br >= puzzle.rows || bc < 0 || bc >= puzzle.cols) continue;
      if (dr2 < 0 || dr2 >= puzzle.rows || dc2 < 0 || dc2 >= puzzle.cols) continue;
      const behind = br * puzzle.cols + bc;
      const dest = dr2 * puzzle.cols + dc2;
      if (!puzzle.floor[behind] || !region.seen[behind]) continue; // 玩家到不了箱子背后
      if (!puzzle.floor[dest] || boxSet.has(dest)) continue;
      if (!reachTable[dest]) continue; // 静态死格
      const nextBoxes = boxes.filter((x) => x !== b).concat(dest).sort((x, y) => x - y);
      if (freeze && frozenDeadlock(puzzle, nextBoxes)) continue;
      out.push({ from: b, dest, dir, nextBoxes, nextPlayer: b });
    }
  }
  return out;
}

/**
 * 最短推法搜索。
 * ways = 最短推法序列条数（交错顺序也算不同，用于诊断）
 * actions = 最短推法「推箱动作集合」的条数（交错顺序归一，用于唯一性判定）
 */
export function solve(puzzle, options = {}) {
  const maxNodes = options.maxNodes ?? 400000;
  const maxMs = options.maxMs ?? 3000;
  const countPlans = options.countPlans ?? false;
  const freeze = options.freeze ?? true;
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
    for (const mv of successors(puzzle, reachTable, region, cur.boxes, freeze)) {
      const nextRegion = reachableRegion(puzzle, mv.nextBoxes, mv.nextPlayer);
      const key = boxesKey(mv.nextBoxes) + '#' + nextRegion.min;
      const nd = cur.d + 1;
      if (!dist.has(key)) {
        dist.set(key, nd);
        ways.set(key, ways.get(cur.key) || 1);
        prev.set(key, { prev: cur.key, box: mv.from, dest: mv.dest, dir: mv.dir });
        queue.push({ key, boxes: mv.nextBoxes, player: mv.nextPlayer, d: nd });
      } else if (dist.get(key) === nd && countPlans) {
        ways.set(key, Math.min(capWays, (ways.get(key) || 0) + (ways.get(cur.key) || 1)));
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

  // 最短推法的「动作集合」去重：交错顺序不同的同一条解只算一条。
  // 做法是在分层图上做一次自后向前的 DP，每个状态最多保留 capWays 个动作签名。
  let actionCount = totalWays;
  if (countPlans && bestDist !== Infinity) {
    const states = new Map();
    for (const st of queue) states.set(st.key, st);
    const levels = new Map();
    for (const [key, d] of dist) {
      if (d > bestDist) continue;
      if (!levels.has(d)) levels.set(d, []);
      levels.get(d).push(key);
    }
    const sigs = new Map();
    for (const key of levels.get(bestDist) || []) {
      const st = states.get(key);
      if (st && isGoalState(st.boxes)) sigs.set(key, ['']);
    }
    for (let d = bestDist - 1; d >= 0; d--) {
      if (Number(process.hrtime.bigint() - start) / 1e6 > maxMs) {
        timedOut = true;
        break;
      }
      for (const key of levels.get(d) || []) {
        if (timedOut) break;
        const st = states.get(key);
        if (!st) continue;
        if (Number(process.hrtime.bigint() - start) / 1e6 > maxMs) {
          timedOut = true;
          break;
        }
        const region = reachableRegion(puzzle, st.boxes, st.player);
        const set = new Set();
        for (const mv of successors(puzzle, reachTable, region, st.boxes, freeze)) {
          const nextRegion = reachableRegion(puzzle, mv.nextBoxes, mv.nextPlayer);
          const nk = boxesKey(mv.nextBoxes) + '#' + nextRegion.min;
          if (dist.get(nk) !== d + 1) continue;
          // 只有「能沿最短路径走到目标」的后继才有签名；其余状态对本层无贡献，
          // 不做这个过滤的话 DP 会在整张可达图上空转（实测把 2 s 预算吃满）。
          const nextSigs = sigs.get(nk);
          if (!nextSigs) continue;
          for (const s of nextSigs) {
            const tokens = s ? s.split('|') : [];
            tokens.push(`${mv.from}>${mv.dest}`);
            set.add(tokens.sort().join('|'));
            if (set.size >= capWays) break;
          }
          if (set.size >= capWays) break;
        }
        sigs.set(key, [...set].slice(0, capWays));
      }
    }
    const startSigs = sigs.get(startKey);
    if (startSigs && startSigs.length) actionCount = Math.min(capWays, startSigs.length);
  }

  return {
    solvable: bestDist !== Infinity,
    pushes: bestDist === Infinity ? null : bestDist,
    ways: totalWays,
    actions: timedOut ? null : actionCount,
    nodes,
    ms: Number(process.hrtime.bigint() - start) / 1e6,
    timedOut,
    plan,
  };
}

// ---------- 生成 ----------

function pocketCells(board, minSecondRing = 2) {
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
      if (secondRing < minSecondRing) continue;
      pockets.push(idx);
    }
  }
  return pockets;
}

function connectedFloor(board, cells) {
  if (!cells.length) return false;
  const seen = new Set([cells[0]]);
  const queue = [cells[0]];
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

// 反向拉箱：箱子朝远离目标的方向被「拉」一格，玩家退到箱子后面
function pullMoves(board, distToGoal, boxes, player) {
  const boxSet = new Set(boxes);
  const region = reachableRegion({ rows: board.rows, cols: board.cols, floor: board.floor }, boxes, player);
  const moves = [];
  for (const b of boxes) {
    const r = Math.floor(b / board.cols);
    const c = b % board.cols;
    for (const [dr, dc] of DIRS) {
      if (r + dr < 0 || r + dr >= board.rows || c + dc < 0 || c + dc >= board.cols) continue;
      if (r - dr < 0 || r - dr >= board.rows || c - dc < 0 || c - dc >= board.cols) continue;
      if (r - 2 * dr < 0 || r - 2 * dr >= board.rows || c - 2 * dc < 0 || c - 2 * dc >= board.cols) continue;
      const stand = (r - dr) * board.cols + (c - dc); // 玩家站的位置（箱子拉完落到这里）
      const back = (r - 2 * dr) * board.cols + (c - 2 * dc); // 玩家拉完后退到的位置
      if (!board.floor[stand] || !region.seen[stand]) continue;
      if (!board.floor[back] || boxSet.has(back)) continue;
      if (distToGoal[stand] <= distToGoal[b]) continue; // 每拉一步箱子都离目标更远
      const nextBoxes = boxes.filter((x) => x !== b).concat(stand).sort((x, y) => x - y);
      moves.push({ b, stand, back, nextBoxes, nextKey: boxesKey(nextBoxes) + '#' + back });
    }
  }
  return moves;
}

function pushDistSum(distToGoal, boxes) {
  let sum = 0;
  for (const b of boxes) sum += Number.isFinite(distToGoal[b]) ? distToGoal[b] : 1e6;
  return sum;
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
  const template = options.template ?? 'room';
  const strategy = options.strategy ?? 'beam';
  const beamWidth = options.beamWidth ?? 8;
  const rng = mulberry32(typeof options.seed === 'number' ? options.seed : seedFromString(String(options.seed ?? 'sokoban')));

  const interior = [];
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) interior.push(r * cols + c);
  const stats = { attempts: 0, boardBad: 0, walkShort: 0, unsolvable: 0, notUnique: 0, pushRange: 0, accepted: 0, pushSamples: [] };

  for (let attempt = 0; attempt < attempts; attempt++) {
    stats.attempts++;
    const board = makeBoard(template, rng, rows, cols, {
      wallDensity,
      splitFrac: options.splitFrac,
      doorFrac: options.doorFrac,
      blocks: options.blocks,
    });
    const free = interior.filter((i) => board.floor[i]);
    if (free.length < boxCount * 2 + 6) { stats.boardBad++; continue; }
    if (!connectedFloor(board, free)) { stats.boardBad++; continue; }
    const goals = new Uint8Array(rows * cols);
    const shuffled = free.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    const goalMode = options.goalMode ?? (template === 'maze' ? 'pocket' : 'random');
    let goalCells;
    if (goalMode === 'pocket') {
      const pockets = pocketCells(board, template === 'maze' ? 1 : 2);
      if (pockets.length < boxCount) { stats.boardBad++; continue; }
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
    let steps = 0;
    if (strategy === 'beam') {
      let frontier = [{ boxes, player }];
      const seen = new Set([boxesKey(boxes) + '#' + player]);
      let best = { boxes, player, score: -1 };
      for (let step = 0; step < pulls; step++) {
        const next = [];
        for (const st of frontier) {
          for (const mv of pullMoves(board, distToGoal, st.boxes, st.player)) {
            if (seen.has(mv.nextKey)) continue;
            seen.add(mv.nextKey);
            next.push({ boxes: mv.nextBoxes, player: mv.back, score: pushDistSum(distToGoal, mv.nextBoxes) });
          }
        }
        if (!next.length) break;
        next.sort((a, b) => b.score - a.score);
        frontier = next.slice(0, beamWidth);
        steps = step + 1;
        if (frontier[0].score > best.score) best = { ...frontier[0] };
      }
      boxes = best.boxes;
      player = best.player;
    } else {
      const seenKeys = new Set([boxesKey(boxes) + '#' + player]);
      for (; steps < pulls; steps++) {
        const moves = pullMoves(board, distToGoal, boxes, player).filter((mv) => !seenKeys.has(mv.nextKey));
        if (!moves.length) break;
        const pickMove = moves[Math.floor(rng() * moves.length)];
        boxes = pickMove.nextBoxes;
        player = pickMove.back;
        seenKeys.add(pickMove.nextKey);
      }
    }
    if (steps < Math.max(4, Math.floor(minPushes * 0.4))) { stats.walkShort++; continue; }
    const puzzle = { rows, cols, floor: board.floor, goals, boxes, player };
    const res = solve(puzzle, { maxNodes: 200000, maxMs: 2000, countPlans: true });
    if (!res.solvable || res.timedOut) { stats.unsolvable++; continue; }
    if (res.actions !== 1) { stats.notUnique++; continue; }
    stats.pushSamples.push(res.pushes);
    if (res.pushes < minPushes || res.pushes > maxPushes) { stats.pushRange++; continue; }
    stats.accepted = 1;
    if (options.statsSink) Object.assign(options.statsSink, stats);
    return {
      puzzle,
      solution: { board: toMap(puzzle), plan: res.plan, pushes: res.pushes },
      metrics: metricsOf(puzzle, res),
      tier: tierByPushes(res.pushes),
    };
  }
  if (options.debug) console.log(JSON.stringify(stats));
  if (options.statsSink) Object.assign(options.statsSink, stats);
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
    planActions: res.actions,
    nodes: res.nodes,
    boxes: puzzle.boxes.length,
    tier: tierByPushes(res.pushes),
  };
}

export function metrics(puzzle) {
  const res = solve(puzzle, { maxNodes: 200000, maxMs: 2000, countPlans: true });
  return metricsOf(puzzle, res);
}

export function propagate(puzzle, options = {}) {
  const res = solve(puzzle, {
    maxNodes: options.maxNodes ?? 200000,
    maxMs: options.maxMs ?? 2000,
    countPlans: true,
    freeze: options.freeze,
  });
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
    timedOut: res.timedOut,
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
    // 唯一性判定用的是「动作集合」口径（交错顺序归一）
    count: res.solvable && !res.timedOut ? res.actions : 0,
    sequences: res.ways,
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
  // 整盘图会让「同模板的两关」看起来几乎一样（墙占了大半字符），去重会误杀；
  // 推箱子的玩法重复应当看推法本身：盘面规模 + 箱数 + 推箱方向序列。
  const board = solution.board || [];
  const plan = solution.plan || [];
  return `${board.length}x${board[0]?.length ?? 0}|n${boxCountOf(board)}|${plan.map((p) => p.dir).join('')}`;
}

function boxCountOf(board) {
  let n = 0;
  for (const line of board) for (const ch of line) if (ch === '$' || ch === '+') n++;
  return n;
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
  nodeCap: 20000,
  noGuess: false,
  minimize: 'not-applicable',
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
