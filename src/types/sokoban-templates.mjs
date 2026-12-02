// 推箱子底板模板库：所有模板只产「地板位图」，箱子/目标/玩家仍由 sokoban.generate 负责。
// 上一轮的负结果：一宽走廊迷宫（maze）里箱子转不了弯，深度反而更低。
// 所以能出深关的模板必须给玩家留绕行空间——split / double / block 都属于这一类。

const DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

export const TEMPLATES = ['room', 'maze', 'split', 'double', 'block'];

function emptyRoom(rows, cols) {
  const floor = new Uint8Array(rows * cols);
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) floor[r * cols + c] = 1;
  return { rows, cols, floor };
}

function roomBoard(rng, rows, cols, wallDensity = 0.14) {
  const board = emptyRoom(rows, cols);
  if (wallDensity > 0) {
    for (let r = 1; r < rows - 1; r++) {
      for (let c = 1; c < cols - 1; c++) {
        if (rng() < wallDensity) board.floor[r * cols + c] = 0;
      }
    }
  }
  return board;
}

// DFS 完美迷宫：走廊宽度 1（保留作对照，已知深度上不去）
function mazeBoard(rng, rows, cols) {
  const floor = new Uint8Array(rows * cols);
  const board = { rows, cols, floor };
  const visited = new Set();
  const stack = [];
  const startIdx = 1 * cols + 1;
  floor[startIdx] = 1;
  visited.add(startIdx);
  stack.push(startIdx);
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const r = Math.floor(cur / cols);
    const c = cur % cols;
    const options = [];
    for (const [dr, dc] of DIRS) {
      const nr = r + 2 * dr;
      const nc = c + 2 * dc;
      if (nr < 1 || nr >= rows - 1 || nc < 1 || nc >= cols - 1) continue;
      const nIdx = nr * cols + nc;
      if (visited.has(nIdx)) continue;
      options.push([nIdx, (r + dr) * cols + (c + dc)]);
    }
    if (!options.length) {
      stack.pop();
      continue;
    }
    const [nIdx, midIdx] = options[Math.floor(rng() * options.length)];
    floor[midIdx] = 1;
    floor[nIdx] = 1;
    visited.add(nIdx);
    stack.push(nIdx);
  }
  return board;
}

// 一道隔墙 + 一个门洞：箱子必须穿过门洞，玩家得绕到箱子另一侧
function splitBoard(rng, rows, cols, opts = {}) {
  const board = emptyRoom(rows, cols);
  const splitFrac = opts.splitFrac ?? 0.5;
  const doorFrac = opts.doorFrac ?? 0.5;
  const wallCol = Math.max(2, Math.min(cols - 3, 2 + Math.floor(splitFrac * (cols - 4))));
  for (let r = 1; r < rows - 1; r++) board.floor[r * cols + wallCol] = 0;
  const doorRows = [Math.max(1, Math.min(rows - 2, 1 + Math.floor(doorFrac * (rows - 2))))];
  for (const r of doorRows) board.floor[r * cols + wallCol] = 1;
  // 隔墙上再开一个「假门」：错开一行但后面是墙，增加绕行判断（不破坏连通性）
  const notch = Math.max(1, Math.min(rows - 2, doorRows[0] + (doorRows[0] < rows / 2 ? 3 : -3)));
  if (notch !== doorRows[0]) board.floor[notch * cols + wallCol] = 0;
  return board;
}

// 两道隔墙 + 两个门洞：四箱关的主力模板
function doubleSplitBoard(rng, rows, cols, opts = {}) {
  if (cols < 11) return splitBoard(rng, rows, cols, opts);
  const board = emptyRoom(rows, cols);
  const leftCol = Math.max(3, Math.floor(cols * 0.35));
  const rightCol = Math.min(cols - 4, Math.floor(cols * 0.65));
  for (let r = 1; r < rows - 1; r++) {
    board.floor[r * cols + leftCol] = 0;
    board.floor[r * cols + rightCol] = 0;
  }
  const doorA = 1 + Math.floor(rng() * (rows - 2));
  const doorB = 1 + Math.floor(rng() * (rows - 2));
  board.floor[doorA * cols + leftCol] = 1;
  board.floor[doorB * cols + rightCol] = 1;
  // 门洞附近再挖 1 格，让玩家能站在门洞侧面换向
  for (const [col, row] of [[leftCol, doorA], [rightCol, doorB]]) {
    if (row + 1 <= rows - 2) board.floor[(row + 1) * cols + col] = 1;
  }
  return board;
}

// 房间内放 2–4 个 1×k 墙块：箱子必须绕着墙块走
function blockBoard(rng, rows, cols, opts = {}) {
  const board = emptyRoom(rows, cols);
  const blocks = opts.blocks ?? 2 + Math.floor(rng() * 3);
  for (let i = 0; i < blocks; i++) {
    const len = 1 + Math.floor(rng() * 3);
    const horizontal = rng() < 0.5;
    const r = 2 + Math.floor(rng() * Math.max(1, rows - 5));
    const c = 2 + Math.floor(rng() * Math.max(1, cols - 5));
    for (let k = 0; k < len; k++) {
      const rr = horizontal ? r : r + k;
      const cc = horizontal ? c + k : c;
      if (rr <= 0 || rr >= rows - 1 || cc <= 0 || cc >= cols - 1) continue;
      board.floor[rr * cols + cc] = 0;
    }
  }
  return board;
}

export function makeBoard(template, rng, rows, cols, opts = {}) {
  switch (template) {
    case 'maze':
      return mazeBoard(rng, rows, cols);
    case 'split':
      return splitBoard(rng, rows, cols, opts);
    case 'double':
      return doubleSplitBoard(rng, rows, cols, opts);
    case 'block':
      return blockBoard(rng, rows, cols, opts);
    case 'room':
    default:
      return roomBoard(rng, rows, cols, opts.wallDensity ?? 0.14);
  }
}
