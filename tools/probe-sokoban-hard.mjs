// 推箱子求解器的性能探针：12×12、4 箱随机局面，看它离「单关 <2s」还有多远。
import { parseMap, solve } from '../src/types/sokoban.mjs';
import { mulberry32 } from '../src/core/rng.mjs';

function buildCase(rng, rows = 12, cols = 12, boxes = 4, wallDensity = 0.16) {
  const grid = [];
  for (let r = 0; r < rows; r++) {
    let line = '';
    for (let c = 0; c < cols; c++) {
      const border = r === 0 || c === 0 || r === rows - 1 || c === cols - 1;
      line += border || rng() < wallDensity ? '#' : ' ';
    }
    grid.push(line);
  }
  const free = [];
  for (let r = 1; r < rows - 1; r++) for (let c = 1; c < cols - 1; c++) if (grid[r][c] === ' ') free.push([r, c]);
  const pick = () => free.splice(Math.floor(rng() * free.length), 1)[0];
  for (let i = 0; i < boxes; i++) {
    const [r, c] = pick();
    grid[r] = grid[r].slice(0, c) + '.' + grid[r].slice(c + 1);
  }
  for (let i = 0; i < boxes; i++) {
    const [r, c] = pick();
    grid[r] = grid[r].slice(0, c) + '$' + grid[r].slice(c + 1);
  }
  const [r, c] = pick();
  grid[r] = grid[r].slice(0, c) + '@' + grid[r].slice(c + 1);
  return grid;
}

const rows = [];
const COUNT = Number(process.env.COUNT ?? 8);
for (let i = 0; i < COUNT; i++) {
  const map = buildCase(mulberry32(7000 + i));
  const puzzle = parseMap(map);
  const freeze = process.env.FREEZE === '1';
  const res = solve(puzzle, { maxNodes: 2000000, maxMs: 2000, countPlans: true, freeze });
  rows.push({ i, freeze, solvable: res.solvable, pushes: res.pushes, ways: res.ways, nodes: res.nodes, ms: Number(res.ms.toFixed(1)), timedOut: res.timedOut });
}
console.log(JSON.stringify(rows, null, 2));
