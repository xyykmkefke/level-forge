// 多解计时校准分析：读计时页导出的 CSV（可多份合并），算三个候选维度与耗时的 Spearman。
// 只统计 result=pass 的记录，giveup 单独计数。用法：
//   node tools/analyze-calibration.mjs docs/calibration-a.csv docs/calibration-b.csv
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const files = args.length ? args : [path.join(ROOT, 'docs', 'multi-calibration.csv')];
const THRESHOLD = 0.6;

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const header = lines[0].split(',');
  return lines.slice(1).filter(Boolean).map((line) => {
    const cols = line.split(',');
    const row = {};
    header.forEach((h, i) => { row[h] = cols[i]; });
    return row;
  });
}

const rows = [];
let skippedGiveup = 0;
let skippedBad = 0;
for (const file of files) {
  if (!fs.existsSync(file)) throw new Error(`找不到 CSV：${file}`);
  for (const r of parseCsv(fs.readFileSync(file, 'utf8'))) {
    if (r.result !== 'pass') { skippedGiveup++; continue; }
    const [rowsN, colsN] = (r.size || '').split('x').map(Number);
    if (!rowsN || !colsN || !Number.isFinite(Number(r.seconds))) { skippedBad++; continue; }
    rows.push({
      file: path.basename(file),
      id: r.level_id,
      size: r.size,
      area: rowsN * colsN,
      solutions: Number(r.solutions),
      unknown: Number(r.unknown_cells),
      clues: Number(r.clue_count),
      seconds: Number(r.seconds),
      checks: Number(r.checks || 0),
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
  return da && db ? num / Math.sqrt(da * db) : 0;
}
const spearman = (a, b) => Number(pearson(rank(a), rank(b)).toFixed(3));

const vars = {
  solutions: rows.map((r) => r.solutions),
  unknown_cells: rows.map((r) => r.unknown),
  area: rows.map((r) => r.area),
  clue_count: rows.map((r) => r.clues),
};
const seconds = rows.map((r) => r.seconds);
const correlations = Object.fromEntries(Object.entries(vars).map(([k, v]) => [
  `${k}_vs_seconds`, { rho: spearman(v, seconds), meets_threshold: Math.abs(spearman(v, seconds)) >= THRESHOLD },
]));
const dist = {};
for (const r of rows) dist[r.id] = (dist[r.id] || 0) + 1;

const report = {
  generated_at: new Date().toISOString(),
  files: files.map((f) => path.basename(f)),
  n_pass: rows.length,
  skipped_giveup: skippedGiveup,
  skipped_invalid: skippedBad,
  threshold: THRESHOLD,
  correlations,
  per_level_seconds: rows.map((r) => ({ id: r.id, size: r.size, solutions: r.solutions, unknown: r.unknown, clues: r.clues, seconds: r.seconds, checks: r.checks })),
  duplicate_levels: Object.fromEntries(Object.entries(dist).filter(([, n]) => n > 1)),
  verdict: Object.values(correlations).some((c) => c.meets_threshold)
    ? '至少一个候选维度达到 |rho| >= 0.6，可进入分档讨论（仍需检查样本量与人次差异）'
    : '没有候选维度达到 |rho| >= 0.6，暂不定多解专用分档',
};

console.log(JSON.stringify(report, null, 2));
