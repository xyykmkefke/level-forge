import { generate } from '../src/types/sokoban.mjs';

// 统计脚本：固定配置下跑 n 次 generate，聚合内部拒收原因，回答「产出率为什么这么低」
const rows = Number(process.argv[2] ?? 11);
const boxes = Number(process.argv[3] ?? 3);
const calls = Number(process.argv[4] ?? 8);
const minPushes = Number(process.argv[5] ?? 15);
const agg = { attempts: 0, boardBad: 0, walkShort: 0, unsolvable: 0, notUnique: 0, pushRange: 0 };
const pushes = [];
const t0 = Date.now();
for (let i = 0; i < calls; i++) {
  const g = generate({
    seed: `rate-${rows}-${boxes}-${minPushes}-${i}`,
    rows,
    cols: rows,
    boxes,
    pulls: 100,
    attempts: 60,
    wallDensity: 0.14,
    template: 'double',
    strategy: 'beam',
    minPushes,
    maxPushes: 60,
    statsSink: agg,
  });
  if (g) pushes.push(g.metrics.pushes);
}
const s = agg.attempts;
console.log(
  JSON.stringify({
    cfg: `${rows}x${rows} boxes=${boxes} minPushes=${minPushes}`,
    calls,
    ok: pushes.length,
    pushes,
    attempts: s,
    rejectPct: {
      boardBad: pct(agg.boardBad),
      walkShort: pct(agg.walkShort),
      unsolvable: pct(agg.unsolvable),
      notUnique: pct(agg.notUnique),
      pushRange: pct(agg.pushRange),
    },
    ms: Date.now() - t0,
  }),
);

function pct(n) {
  return s ? Number(((n / s) * 100).toFixed(1)) : 0;
}
