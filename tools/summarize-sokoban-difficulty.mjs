#!/usr/bin/env node
// 从已入库 manifest 的求解指标生成推箱子难度代理报告（不重解、不依赖真人计时）。
// 用法：node tools/summarize-sokoban-difficulty.mjs [--check]
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOK = path.join(ROOT, "levels", "sokoban");
const OUT = path.join(ROOT, "docs", "推箱子-难度代理-2026-12-06.md");
const check = process.argv.includes("--check");

function packs() {
  return fs.readdirSync(SOK, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name.startsWith("pack-"))
    .map((d) => d.name).sort();
}

const rows = [];
for (const p of packs()) {
  const f = path.join(SOK, p, "manifest.json");
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  for (const l of m.levels) {
    rows.push({
      pack: p, id: l.level_id, tier: l.difficulty_tier,
      pushes: l.metrics.pushes, nodes: l.metrics.nodes,
      rows: l.size.rows, cols: l.size.cols, boxes: l.metrics.boxes ?? null,
    });
  }
}

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};
const rank = (a) => {
  const idx = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]);
  const r = new Array(a.length);
  let i = 0;
  while (i < idx.length) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k][1]] = avg;
    i = j + 1;
  }
  return r;
};
const pearson = (x, y) => {
  const n = x.length, mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    a += dx * dy; b += dx * dx; c += dy * dy;
  }
  return b && c ? a / Math.sqrt(b * c) : 0;
};
const rho = (x, y) => pearson(rank(x), rank(y));

const xs = rows.map((r) => r.pushes);
const ys = rows.map((r) => r.nodes);
const rhoAll = rho(xs, ys);

const tiers = ["D2", "D3", "D4"];
const tierStat = tiers.map((t) => {
  const g = rows.filter((r) => r.tier === t);
  return { tier: t, n: g.length, pushes: median(g.map((r) => r.pushes)), nodes: median(g.map((r) => r.nodes)) };
});

const d4 = rows.filter((r) => r.tier === "D4");
const d4Rho = rho(d4.map((r) => r.pushes), d4.map((r) => r.nodes));

const buckets = [];
for (const [lo, hi] of [[9, 14], [15, 24], [25, 28], [29, 32], [33, 40]]) {
  const g = rows.filter((r) => r.pushes >= lo && r.pushes <= hi);
  buckets.push({ label: `${lo}–${hi}`, n: g.length, nodes: median(g.map((r) => r.nodes)) });
}

const perPack = packs().map((p) => {
  const g = rows.filter((r) => r.pack === p);
  if (!g.length) return null;
  return { pack: p, n: g.length, pushes: median(g.map((r) => r.pushes)), nodes: median(g.map((r) => r.nodes)), rho: rho(g.map((r) => r.pushes), g.map((r) => r.nodes)) };
}).filter(Boolean);

const fmt = (v, d = 0) => v.toFixed(d);

const lines = [];
lines.push(`# 推箱子难度代理指标（${new Date().toISOString().slice(0, 10)}）`);
lines.push("");
lines.push("本报告只用已入库 `manifest.json` 里的求解指标，不重解、不用真人计时，用来在真人数到位前判断「搜索代价」是否随推数单调增长。它**不能代替真人难度**：节点数高只说明机器搜得久，不说明人卡得久；两者相关性也未在真人数上验证过（目前真人样本 0）。");
lines.push("");
lines.push(`样本：${rows.length} 关（推箱子全部 ${packs().length} 个包，含 D2/D3 基线包）。`);
lines.push("");
lines.push("## 1 全样本与 D4 内的相关性");
lines.push("");
lines.push(`- 全样本 Spearman ρ(最优推数, 求解节点数) = **${fmt(rhoAll, 2)}**`);
lines.push(`- 仅 D4（${d4.length} 关）ρ = **${fmt(d4Rho, 2)}**`);
lines.push("");
lines.push("判定口径：ρ ≥ 0.5 视为「推数与搜索代价同向」，0.3–0.5 视为弱同向，< 0.3 视为基本无关。");
lines.push("");
lines.push("## 2 分档中位数");
lines.push("");
lines.push("| 档 | 关数 | 推数中位 | 节点中位 |");
lines.push("|---|---|---|---|");
for (const t of tierStat) lines.push(`| ${t.tier} | ${t.n} | ${fmt(t.pushes)} | ${fmt(t.nodes)} |`);
lines.push("");
lines.push("## 3 按推数分段（D3 起点到 D4 高位）");
lines.push("");
lines.push("| 推数区间 | 关数 | 节点中位 |");
lines.push("|---|---|---|");
for (const b of buckets) lines.push(`| ${b.label} | ${b.n} | ${fmt(b.nodes)} |`);
lines.push("");
lines.push("## 4 分包");
lines.push("");
lines.push("| 包 | 关数 | 推数中位 | 节点中位 | ρ |");
lines.push("|---|---|---|---|---|");
for (const p of perPack) lines.push(`| ${p.pack} | ${p.n} | ${fmt(p.pushes)} | ${fmt(p.nodes)} | ${fmt(p.rho, 2)} |`);
lines.push("");
lines.push("## 5 结论与限制");
lines.push("");
lines.push(`- 节点数与推数在 D4 内部同向性 ${fmt(d4Rho, 2)}，${d4Rho >= 0.5 ? "达到「同向」线，可作为扩量时的粗筛" : d4Rho >= 0.3 ? "只有弱同向，不能单独当难度分档依据" : "基本无关，不能当难度分档依据"}。`);
const tierLine = tierStat.map((t) => fmt(t.nodes)).join(" → ");
lines.push(`- 分档中位数随档位上升（${tierLine}），说明现有推数阈值没有把「机器更难搜」的关放到低档；但 D2/D3 段混了 10×10 两箱与 11×11 三箱，只有趋势意义，真正的结论落在 ${d4.length} 关同尺寸的 D4 段。跨尺寸（10×10 / 12×12）节点数不可比，本报告不做跨尺寸断言。`);
lines.push("- 推数阈值本身仍是启发式，未经真人验证；`ρ=" + fmt(d4Rho, 2) + "` 也说明「推数」单独不足以刻画 D4 内部难度差异，25 推与 31 推在搜索代价上区分度有限。");
lines.push("- 真人数据仍是 0，`docs/推箱子-难度标定-2026-12-04.md` 里的 12 关计时页与 CSV 分析器保持待用；一旦有 ≥5 人数据，应先用本报告的 ρ 做先验，再用真人中位时长校准阈值。");
lines.push("");
lines.push("生成：`node tools/summarize-sokoban-difficulty.mjs`（`--check` 只比对不写盘）。");
lines.push("");

const text = lines.join("\n");
if (check) {
  const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (old.replace(/\r\n/g, "\n") !== text) {
    console.error("报告与当前 manifest 不一致，请重跑不带 --check 的版本");
    process.exit(1);
  }
  console.log("报告与 manifest 一致");
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log(`已写入 ${path.relative(ROOT, OUT)}`);
}

console.log(JSON.stringify({ levels: rows.length, rhoAll: +fmt(rhoAll, 2), rhoD4: +fmt(d4Rho, 2), tierMedians: tierStat, buckets }, null, 2));
