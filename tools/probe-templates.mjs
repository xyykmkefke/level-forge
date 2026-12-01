import { generate } from '../src/types/sokoban.mjs';

const configs = [
  { template: 'maze', rows: 11, cols: 11, boxes: 2, pulls: 60, minPushes: 8 },
  { template: 'maze', rows: 11, cols: 11, boxes: 3, pulls: 60, minPushes: 8 },
  { template: 'maze', rows: 13, cols: 13, boxes: 3, pulls: 80, minPushes: 12 },
];
for (const cfg of configs) {
  const pushes = [];
  const nodes = [];
  const t0 = Date.now();
  for (let i = 0; i < 6; i++) {
    const g = generate({ ...cfg, seed: `maze-${cfg.rows}-${cfg.boxes}-${i}`, attempts: 400 });
    if (g) {
      pushes.push(g.metrics.pushes);
      nodes.push(g.metrics.nodes);
    }
  }
  console.log(JSON.stringify({ rows: cfg.rows, boxes: cfg.boxes, ok: `${pushes.length}/6`, pushes, nodes, ms: Date.now() - t0 }));
}
