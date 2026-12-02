// 多解难度体检：解数 vs 传播轮数 / 提示数 / 未知格比例，判断 D1 塌缩是标定问题还是题面本身。
// 只读，不改 ruleset；输出 docs/实验-多解难度-2026-12-02.json。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packs = fs.readdirSync(path.join(ROOT, 'levels', 'nonogram-multi'))
  .filter((d) => /^pack-/.test(d))
  .sort();

const rows = [];
for (const dir of packs) {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'levels', 'nonogram-multi', dir, 'manifest.json'), 'utf8'));
  const answers = JSON.parse(fs.readFileSync(path.join(ROOT, 'answers', 'nonogram-multi', `${dir}.json`), 'utf8'));
  for (const lv of manifest.levels) {
    const sol = answers[lv.level_id];
    if (!sol) continue;
    const filled = sol.cells.reduce((a, v) => a + (v ? 1 : 0), 0);
    const total = sol.rows * sol.cols;
    rows.push({
      pack: manifest.pack_id,
      id: lv.level_id,
      size: `${lv.size.rows}x${lv.size.cols}`,
      solutions: lv.metrics.solutionCount,
      tier: lv.difficulty_tier,
      rounds: lv.metrics.rounds,
      firstStepRatio: lv.metrics.firstStepRatio,
      unknown: lv.metrics.unknownAtFixpoint,
      unknownRatio: Number((lv.metrics.unknownAtFixpoint / total).toFixed(4)),
      clues: lv.metrics.clueCount,
      cluesPerCell: Number((lv.metrics.clueCount / total).toFixed(4)),
      fillRatio: Number((filled / total).toFixed(4)),
    });
  }
}

function rank(values) {
  const sorted = values.map((v, i) => [v, i]).sort((a, b) => a[0] - b[0]);
  const out = new Array(values.length);
  let i = 0;
  while (i < sorted.length) {
    let j = i;
    while (j + 1 < sorted.length && sorted[j + 1][0] === sorted[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) out[sorted[k][1]] = avg;
    i = j + 1;
  }
  return out;
}

function pearson(a, b) {
  const n = a.length;
  const ma = a.reduce((x, y) => x + y, 0) / n;
  const mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) {
    num += (a[i] - ma) * (b[i] - mb);
    da += (a[i] - ma) ** 2;
    db += (b[i] - mb) ** 2;
  }
  return num / Math.sqrt(da * db);
}

function spearman(a, b) {
  return Number(pearson(rank(a), rank(b)).toFixed(3));
}

const byCount = {};
for (const r of rows) {
  const k = r.solutions;
  byCount[k] ??= { n: 0, sizes: {}, rounds: [], clues: [], unknownRatio: [], unknowns: [], fillRatio: [], tiers: {} };
  byCount[k].n++;
  byCount[k].sizes[r.size] = (byCount[k].sizes[r.size] || 0) + 1;
  byCount[k].rounds.push(r.rounds);
  byCount[k].clues.push(r.clues);
  byCount[k].unknownRatio.push(r.unknownRatio);
  byCount[k].unknowns.push(r.unknown);
  byCount[k].fillRatio.push(r.fillRatio);
  byCount[k].tiers[r.tier] = (byCount[k].tiers[r.tier] || 0) + 1;
}

const avg = (xs) => Number((xs.reduce((a, b) => a + b, 0) / xs.length).toFixed(3));
const report = {
 generated_at: new Date().toISOString(),
 levels: rows.length,
 packs,
 by_solution_count: Object.fromEntries(Object.entries(byCount).sort(([a], [b]) => Number(a) - Number(b)).map(([k, v]) => [k, {
   n: v.n,
   sizes: v.sizes,
   tiers: v.tiers,
   avg_rounds: avg(v.rounds),
   avg_clues: avg(v.clues),
   avg_unknown_ratio: avg(v.unknownRatio),
   avg_fill_ratio: avg(v.fillRatio),
   avg_unknown_cells: avg(v.unknowns),
   max_unknown_cells: Math.max(...v.unknowns),
 }])),
 correlations: {
   solutions_vs_rounds: spearman(rows.map((r) => r.solutions), rows.map((r) => r.rounds)),
   solutions_vs_clues: spearman(rows.map((r) => r.solutions), rows.map((r) => r.clues)),
   solutions_vs_unknown_ratio: spearman(rows.map((r) => r.solutions), rows.map((r) => r.unknownRatio)),
   solutions_vs_clues_per_cell: spearman(rows.map((r) => r.solutions), rows.map((r) => r.cluesPerCell)),
   rounds_vs_unknown_ratio: spearman(rows.map((r) => r.rounds), rows.map((r) => r.unknownRatio)),
 },
 tier_histogram: rows.reduce((acc, r) => ((acc[r.tier] = (acc[r.tier] || 0) + 1), acc), {}),
 levels: rows,
};

fs.writeFileSync(path.join(ROOT, 'docs', '实验-多解难度-2026-12-02.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ levels: report.levels, by_solution_count: report.by_solution_count, correlations: report.correlations, tier_histogram: report.tier_histogram }, null, 2));
