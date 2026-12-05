// 推箱子高推力供给探测：固定 11×11 / 三箱，抬高最短推数下限，扫种子看能不能出目标区间。
// 用法：node tools/probe-sokoban-d4.mjs [--count 50] [--min 25] [--budget 300] [--rows 11] [--cols 11] [--boxes 3] [--judge]
//       --judge 额外跑唯一最短解判定，report unique 数与唯一解的推数分布。
import { judge } from '../src/core/oracle.mjs';
import { adapter as sokoban, generate } from '../src/types/sokoban.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const count = Number(arg('count', 50));
const minPushes = Number(arg('min', 25));
const budgetMs = Number(arg('budget', 300)) * 1000;
const template = arg('template', 'double');
const wallDensity = Number(arg('wall-density', 0.14));
const withJudge = process.argv.includes('--judge');
// 同参数重复采样要换种子段，否则跑的是同一批盘
const seedOffset = Number(arg('seed-offset', 0));
const started = Date.now();
const rows = Number(arg('rows', 11));
const cols = Number(arg('cols', 11));
const boxes = Number(arg('boxes', 3));
const accepted = [];
let tried = 0;

while (tried < count && Date.now() - started < budgetMs) {
  // 11×11 三箱沿用旧种子格式，保证 d4-11-34-* 这类已记录的种子段可复现
  const seed = rows === 11 && cols === 11 && boxes === 3
    ? `d4-11-${minPushes}-${seedOffset + tried}`
    : `d4-${rows}x${cols}-b${boxes}-${minPushes}-${seedOffset + tried}`;
  tried++;
  const g = generate({
    seed,
    rows,
    cols,
    boxes,
    pulls: 120,
    attempts: 80,
    wallDensity,
    template,
    ...(template === 'split' ? { splitFrac: 0.5, doorFrac: 0.5 } : {}),
    strategy: 'beam',
    minPushes,
    maxPushes: 60,
  });
  if (!g) continue;
  if (withJudge) {
    const j = judge(sokoban, { puzzle: g.puzzle, solution: g.solution });
    if (!j.ok) {
      console.log(`rejected ${seed} pushes=${g.metrics.pushes} reason=${j.reason || 'not-unique'}`);
      continue;
    }
    accepted.push({ seed, pushes: j.metrics.pushes, nodes: j.metrics.nodes, unique: true });
    console.log(`accepted ${seed} pushes=${j.metrics.pushes} nodes=${j.metrics.nodes} unique=true`);
    continue;
  }
  accepted.push({ seed, pushes: g.metrics.pushes, nodes: g.metrics.nodes, unique: null });
  console.log(`accepted ${seed} pushes=${g.metrics.pushes} nodes=${g.metrics.nodes}`);
}

const byPushes = {};
for (const a of accepted) byPushes[a.pushes] = (byPushes[a.pushes] || 0) + 1;
console.log(JSON.stringify({
  rows,
  cols,
  boxes,
  minPushes,
  template,
  wallDensity,
  judged: withJudge,
  tried,
  accepted: accepted.length,
  unique: withJudge ? accepted.filter((a) => a.unique).length : null,
  byPushes,
  maxPushes: accepted.length ? Math.max(...accepted.map((a) => a.pushes)) : 0,
  ms: Date.now() - started,
}, null, 2));

