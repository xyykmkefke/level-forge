// 推箱子计时校准分析：读 app/calibrate-sokoban.html 导出的 CSV（可多份合并），
// 看「最优推数」是否与真人时长同向，并判断 D4 边界（25 推）是否可用。
// 用法：node tools/analyze-calibration-sokoban.mjs <csv 文件或目录>...
// 放弃（）按用时下限计入，同时单列通关样本。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (!args.length) {
  console.error('用法：node tools/analyze-calibration-sokoban.mjs <csv 文件或目录>...');
  process.exit(2);
}

function expand(p) {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) throw new Error('找不到 ' + p);
  if (fs.statSync(abs).isDirectory()) {
    return fs.readdirSync(abs).filter((f) => f.endsWith('.csv')).sort().map((f) => path.join(abs, f));
  }
  return [abs];
}

const files = args.flatMap(expand).filter((f) => fs.statSync(f).isFile());
const rows = [];
let skipped = 0;
for (const f of files) {
  const text = fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim();
  if (!text) continue;
  const [head, ...body] = text.split(/\r?\n/);
  const cols = head.split(',');
  for (const line of body) {
    if (!line.trim()) continue;
    const cells = line.split(',');
    const r = {};
    cols.forEach((c, i) => { r[c] = cells[i]; });
    const seconds = Number(r.seconds);
    if (!Number.isFinite(seconds) || !Number(r.pushes_best)) { skipped++; continue; }
    rows.push({
      file: path.basename(f),
      participant: r.participant || path.basename(f, '.csv').replace(/^sokoban-calibration-/, ''),
      order: Number(r.order_index || 0),
      mode: r.order_mode || 'fixed',
      id: r.level_id,
      pack: r.pack,
      tier: r.tier,
      best: Number(r.pushes_best),
      seconds,
      moves: Number(r.moves || 0),
      pushes: Number(r.pushes || 0),
      undos: Number(r.undos || 0),
      resets: Number(r.resets || 0),
      result: r.result,
    });
  }
}
if (!rows.length) { console.error('没有可用记录'); process.exit(1); }

const median = (xs) => {
  if (!xs.length) return null;
  const a = xs.slice().sort((x, y) => x - y);
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Number(((a[m - 1] + a[m]) / 2).toFixed(1));
};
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
  const ma = a.reduce((x, y) => x + y, 0) / n, mb = b.reduce((x, y) => x + y, 0) / n;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return da && db ? num / Math.sqrt(da * db) : 0;
}
const spearman = (a, b) => (a.length >= 3 ? Number(pearson(rank(a), rank(b)).toFixed(3)) : null);

const participants = [...new Set(rows.map((r) => r.participant))].sort();
const passRows = rows.filter((r) => r.result === 'pass');
const rhoAll = spearman(rows.map((r) => r.best), rows.map((r) => r.seconds));
const rhoPass = spearman(passRows.map((r) => r.best), passRows.map((r) => r.seconds));

const buckets = [...new Set(rows.map((r) => r.best))].sort((a, b) => a - b);
const bucketStats = buckets.map((b) => {
  const rs = rows.filter((r) => r.best === b);
  const p = rs.filter((r) => r.result === 'pass');
  return {
    pushes: b,
    tier: rs[0].tier,
    n: rs.length,
    pass: p.length,
    seconds_median: median(p.map((r) => r.seconds)),
    seconds_median_all: median(rs.map((r) => r.seconds)),
    step_ratio: p.length ? median(p.map((r) => r.moves / Math.max(1, r.best))) : null,
  };
});
const steps = [];
for (let i = 1; i < bucketStats.length; i++) {
  const a = bucketStats[i - 1], b = bucketStats[i];
  steps.push({ from: a.pushes, to: b.pushes, delta: Number((b.seconds_median_all - a.seconds_median_all).toFixed(1)), up: b.seconds_median_all > a.seconds_median_all });
}
const monotone = steps.filter((s) => s.up).length;
const d3 = bucketStats.find((x) => x.pushes === 23);
const d4 = bucketStats.find((x) => x.pushes === 25);
const boundaryRatio = d3 && d4 && d3.seconds_median_all ? Number((d4.seconds_median_all / d3.seconds_median_all).toFixed(2)) : null;
// 23→25 只差 2 推，用绝对倍数判边界不公平。判据 v2：用「每多 1 推的增长倍率」
// 而不是全程线性斜率——时长随推数是指数级涨的，拿浅区的线性斜率当基准会把真数据判死
// （合成 rise 模型实测 boundary_slope_ratio=0.17 被误拒）。这里取相邻档的几何增长率：
//   g = (T_hi / T_lo) ^ (1 / Δ推)
// 边界 23→25 的 g 与其余相邻档 g 的中位比 ≥ 0.6 即视为边界未塌陷。
const lo = bucketStats[0], hi = bucketStats[bucketStats.length - 1];
const slopeOverall = hi.pushes > lo.pushes ? (hi.seconds_median_all - lo.seconds_median_all) / (hi.pushes - lo.pushes) : 0;
const boundarySlope = d3 && d4 ? (d4.seconds_median_all - d3.seconds_median_all) / 2 : 0;
const boundarySlopeRatio = slopeOverall ? Number((boundarySlope / slopeOverall).toFixed(2)) : null;
const growth = steps.map((s, i) => {
  const a = bucketStats[i], b = bucketStats[i + 1];
  return a.seconds_median_all > 0 ? { from: a.pushes, to: b.pushes, g: Number(Math.pow(b.seconds_median_all / a.seconds_median_all, 1 / (b.pushes - a.pushes)).toFixed(3)) } : null;
}).filter(Boolean);
const boundaryGrowth = growth.find((x) => x.from === 23 && x.to === 25) || null;
const others = growth.filter((x) => !(x.from === 23 && x.to === 25)).map((x) => x.g);
const medianGrowth = median(others);
const boundaryGrowthRatio = boundaryGrowth && medianGrowth ? Number((boundaryGrowth.g / medianGrowth).toFixed(2)) : null;
// 更稳的判据：整段量表上对 ln(中位秒) 做最小二乘，得每推的对数斜率 β；
// 边界局部对数斜率 / β 就是「23→25 这段吃到的增速占全程每推增速的几成」。
// 与增长倍率中位比不同，它不受指数曲率影响（rise 模型实测 0.92 vs 理论 1.0）。
const fitPush = bucketStats.map((x) => x.pushes);
const fitLog = bucketStats.map((x) => Math.log(Math.max(1, x.seconds_median_all)));
const mX = fitPush.reduce((a, b) => a + b, 0) / fitPush.length;
const mY = fitLog.reduce((a, b) => a + b, 0) / fitLog.length;
let numXY = 0, denXX = 0;
for (let i = 0; i < fitPush.length; i++) { numXY += (fitPush[i] - mX) * (fitLog[i] - mY); denXX += (fitPush[i] - mX) ** 2; }
const beta = denXX ? numXY / denXX : 0;
// 判据 v2：以 25 推为结点的分段对数线性回归（用逐条通关记录，不用档中位数，
// 后者在 6 人样本下抖动大到能把 rise 模型判成 0.49）。ln(秒) = a + b1·min(推,25) + b2·max(0,推-25)，
// 边界是否塌陷看 b2 / b1：塌陷意味着过了 25 推每多 1 推几乎不再多花时间。
const fitRows = passRows.length >= 8 ? passRows : rows;
let s11 = 0, s12 = 0, s22 = 0, s1y = 0, s2y = 0, n = 0;
for (const r of fitRows) {
  const x1 = Math.min(r.best, 25);
  const x2 = Math.max(0, r.best - 25);
  const y = Math.log(Math.max(1, r.seconds));
  s11 += x1 * x1; s12 += x1 * x2; s22 += x2 * x2; s1y += x1 * y; s2y += x2 * y; n++;
}
const det = s11 * s22 - s12 * s12;
const b1 = det ? (s1y * s22 - s2y * s12) / det : 0;
const b2 = det ? (s2y * s11 - s1y * s12) / det : 0;
const refSlope = b1;
const boundaryLocalSlope = b2;
const boundaryLogIndex = b1 ? Number((b2 / b1).toFixed(2)) : null;

const perLevel = [...new Set(rows.map((r) => r.id))].sort().map((id) => {
  const rs = rows.filter((r) => r.id === id);
  const p = rs.filter((r) => r.result === 'pass');
  return {
    id, pack: rs[0].pack, pushes: rs[0].best, tier: rs[0].tier,
    n: rs.length, pass: p.length, giveup: rs.length - p.length,
    seconds_median: median(p.map((r) => r.seconds)),
    seconds_median_all: median(rs.map((r) => r.seconds)),
    moves_median: median(p.map((r) => r.moves)),
  };
});

const enough = participants.length >= 5;
const usable = monotone === steps.length && (rhoAll ?? 0) >= 0.5 && (boundaryLogIndex ?? 0) >= 0.5;
const verdict = enough
  ? (usable
    ? '按最优推数分档与真人时长同向：每多 1 推的时长增速在 23→25 边界处未塌陷，D4 下沿 25 推可保留；40 推以上（D5）仍缺数据。'
    : '分档与真人时长未形成稳定单调，或 23→25 的每推增长倍率明显低于其余档（边界塌陷），不建议继续按 25/40 推硬切 D4；先补样本，或改为「推数 + 步/推比」复合分档。')
  : `参与者 ${participants.length} 人 < 5，仅作方向性参考，不据此改阈值。`;

const report = {
  generated_at: new Date().toISOString(),
  files: files.map((f) => path.basename(f)),
  n_records: rows.length,
  n_pass: passRows.length,
  skipped_invalid: skipped,
  participants: participants.map((p) => {
    const rs = rows.filter((r) => r.participant === p);
    return { participant: p, n: rs.length, pass: rs.filter((r) => r.result === 'pass').length, mode: rs[0].mode, avg_seconds: Number((rs.reduce((a, r) => a + r.seconds, 0) / rs.length).toFixed(1)) };
  }),
  spearman_pushes_vs_seconds: rhoAll,
  spearman_pushes_vs_seconds_pass_only: rhoPass,
  bucket_stats: bucketStats,
  adjacent_steps: steps,
  monotone_pairs: `${monotone}/${steps.length}`,
  d4_boundary_ratio: boundaryRatio,
  boundary_slope_ratio: boundarySlopeRatio,
  adjacent_growth: growth,
  boundary_growth: boundaryGrowth,
  boundary_growth_ratio: boundaryGrowthRatio,
  log_slope_per_push: Number(beta.toFixed(4)),
  boundary_log_index: boundaryLogIndex,
  piecewise_slope_before25: Number(b1.toFixed(4)),
  piecewise_slope_after25: Number(b2.toFixed(4)),
  seconds_per_push_overall: Number(slopeOverall.toFixed(2)),
  per_level: perLevel,
  verdict,
};
console.log(JSON.stringify(report, null, 2));

const md = `# 推箱子计时校准报告（${new Date().toISOString().slice(0, 10)}）

- 记录 ${rows.length} 条（通关 ${passRows.length} / 放弃 ${rows.length - passRows.length}），参与者 ${participants.length} 人：${participants.join('、')}
- 量表：11×11 三箱，20 / 23 / 25 / 28 / 31 / 34 / 37 推各 2 关
- Spearman ρ(最优推数, 秒) = ${rhoAll ?? '—'}（仅通关 ${rhoPass ?? '—'}）
- 相邻档递增 ${monotone}/${steps.length}；D4 下沿 / D3 顶 中位时长比 = ${boundaryRatio ?? '—'}
- 分段回归（结点 25 推）每推对数斜率：25 前 ${b1.toFixed(3)}、25 后 ${b2.toFixed(3)}，比值 ${boundaryLogIndex ?? '—'}（判据 v2，≥0.5 视为边界未塌陷）

**${verdict}**

## 按推数档

| 推数 | 档 | 记录 | 通关 | 通关中位秒 | 全样本中位秒 | 步/推比 |
| --- | --- | --- | --- | --- | --- | --- |
${bucketStats.map((x) => `| ${x.pushes} | ${x.tier} | ${x.n} | ${x.pass} | ${x.seconds_median ?? '—'} | ${x.seconds_median_all} | ${x.step_ratio === null ? '—' : x.step_ratio.toFixed(2)} |`).join('\n')}

## 按关卡

| 关卡 | 包 | 推数 | 档 | 记录 | 通关 | 放弃 | 通关中位秒 | 全样本中位秒 | 通关中位步数 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${perLevel.map((x) => `| ${x.id} | ${x.pack} | ${x.pushes} | ${x.tier} | ${x.n} | ${x.pass} | ${x.giveup} | ${x.seconds_median ?? '—'} | ${x.seconds_median_all} | ${x.moves_median ?? '—'} |`).join('\n')}

## 方法与局限

- 时长从进入关卡开始，通关或放弃时停表；「重来」不清零计时，避免刷表。
- 最优推数与难度在完成后才显示，减少锚定。
- 放弃是删失数据，这里用用时下限近似；≥5 人后可做生存分析。
- 建议固定顺序与随机顺序各跑一半（\`?shuffle=1&seed=101\`），检验顺序效应。
`;

fs.mkdirSync(path.join(ROOT, 'reports'), { recursive: true });
const out = path.join(ROOT, 'reports', `calibration-sokoban-${new Date().toISOString().slice(0, 10)}.md`);
fs.writeFileSync(out, md);
console.error('写入 ' + path.relative(ROOT, out));

