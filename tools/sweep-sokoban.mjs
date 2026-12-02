// 模板参数扫描：每种模板给一个时间预算，统计接受率与推数分布。
// 用法：node tools/sweep-sokoban.mjs [--rows 12] [--boxes 4] [--budget 120]
import { generate } from '../src/types/sokoban.mjs';

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const rows = Number(arg('rows', 12));
const boxes = Number(arg('boxes', 4));
const budgetMs = Number(arg('budget', 120)) * 1000;

const configs = [
  { template: 'room', wallDensity: 0.2 },
  { template: 'split', splitFrac: 0.5, doorFrac: 0.5 },
  { template: 'split', splitFrac: 0.35, doorFrac: 0.5 },
  { template: 'double' },
  { template: 'block', blocks: 3 },
];

const results = [];
for (const cfg of configs) {
  const started = Date.now();
  const pushes = [];
  const nodes = [];
  let seeds = 0;
  let accepted = 0;
  while (Date.now() - started < budgetMs && seeds < 30) {
    const g = generate({
      ...cfg,
      rows,
      cols: rows,
      boxes,
      pulls: 100,
      attempts: 60,
      strategy: 'beam',
      minPushes: 12,
      maxPushes: 60,
      seed: `sweep-${rows}-${boxes}-${seeds}`,
    });
    seeds++;
    if (!g) continue;
    accepted++;
    pushes.push(g.metrics.pushes);
    nodes.push(g.metrics.nodes);
  }
  results.push({
    config: cfg,
    rows,
    boxes,
    seeds,
    accepted,
    acceptRate: seeds ? Number((accepted / seeds).toFixed(3)) : 0,
    pushes,
    maxNodes: nodes.length ? Math.max(...nodes) : 0,
    ms: Date.now() - started,
  });
  console.log(JSON.stringify(results[results.length - 1]));
}
console.log('SUMMARY ' + JSON.stringify(results));
