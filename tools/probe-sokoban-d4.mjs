// 推箱子 D4 供给探测：固定 11×11 / 三箱，抬高最短推数下限，扫种子看能不能出 25 推以上。
// 用法：node tools/probe-sokoban-d4.mjs [--count 50] [--min 25] [--budget 300]
import { generate } from '../src/types/sokoban.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const count = Number(arg('count', 50));
const minPushes = Number(arg('min', 25));
const budgetMs = Number(arg('budget', 300)) * 1000;
const template = arg('template', 'double');
const wallDensity = Number(arg('wall-density', 0.14));
const started = Date.now();
const rows = 11;
const cols = 11;
const boxes = 3;
const accepted = [];
let tried = 0;

while (tried < count && Date.now() - started < budgetMs) {
  const seed = `d4-${rows}-${minPushes}-${tried}`;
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
  accepted.push({ seed, pushes: g.metrics.pushes, nodes: g.metrics.nodes });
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
  tried,
  accepted: accepted.length,
  byPushes,
  maxPushes: accepted.length ? Math.max(...accepted.map((a) => a.pushes)) : 0,
  ms: Date.now() - started,
}, null, 2));
