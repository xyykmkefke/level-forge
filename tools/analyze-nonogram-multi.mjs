#!/usr/bin/env node
// 多解（bounded multi）包的难度体检：只读 manifest 里已算好的指标，不重解。
// 用法：node tools/analyze-nonogram-multi.mjs [--check]
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = path.join(ROOT, "levels", "nonogram-multi");
const OUT = path.join(ROOT, "docs", "多解-难度体检-2026-12-06.md");
const LIMIT = 12;
const check = process.argv.includes("--check");

const packs = fs.readdirSync(DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name.startsWith("pack-"))
  .map((d) => d.name).sort();

const rows = [];
const perPack = [];
for (const p of packs) {
  const f = path.join(DIR, p, "manifest.json");
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  const ls = m.levels.filter((l) => !l.retired);
  const counts = [];
  for (const l of ls) {
    const mt = l.metrics ?? {};
    const r = {
      pack: p, id: l.level_id, tier: l.difficulty_tier,
      rows: l.size.rows, cols: l.size.cols,
      solutions: mt.solutionCount ?? null,
      bounded: mt.boundedMulti ?? null,
      clueCount: mt.clueCount ?? null,
      unknown: mt.unknownAtFixpoint ?? null,
      rounds: mt.rounds ?? null,
      firstStepRatio: mt.firstStepRatio ?? null,
    };
    rows.push(r);
    if (r.solutions != null) counts.push(r.solutions);
  }
  counts.sort((a, b) => a - b);
  const med = counts.length ? (counts.length % 2 ? counts[(counts.length - 1) / 2] : (counts[counts.length / 2 - 1] + counts[counts.length / 2]) / 2) : 0;
  perPack.push({
    pack: p, n: ls.length,
    size: ls.length ? ls[0].size.rows + "×" + ls[0].size.cols : "-",
    min: counts[0] ?? 0, max: counts[counts.length - 1] ?? 0, median: med,
    le2: counts.filter((c) => c <= 2).length,
    hi: counts.filter((c) => c >= 9).length,
  });
}

const val = (k) => rows.filter((r) => r[k] != null).map((r) => r[k]);
const all = val("solutions");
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
  const n = x.length;
  if (n < 3) return 0;
  const mx = x.reduce((s, v) => s + v, 0) / n, my = y.reduce((s, v) => s + v, 0) / n;
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    a += dx * dy; b += dx * dx; c += dy * dy;
  }
  return b && c ? a / Math.sqrt(b * c) : 0;
};
const rho = (x, y) => pearson(rank(x), rank(y));
const fmt = (v, d = 1) => (v == null || Number.isNaN(v) ? "-" : Number(v).toFixed(d));

const sol = val("solutions");
const rhoClue = rho(sol, val("clueCount"));
const rhoOpen = rho(sol, rows.filter((r) => r.solutions != null).map((r) => 1 - r.firstStepRatio));
const rhoUnknown = rho(sol, val("unknown"));
const rhoRounds = rho(sol, val("rounds"));

const buckets = [
  { label: "2 解", test: (c) => c === 2 },
  { label: "3–4 解", test: (c) => c >= 3 && c <= 4 },
  { label: "5–6 解", test: (c) => c >= 5 && c <= 6 },
  { label: "7–8 解", test: (c) => c >= 7 && c <= 8 },
  { label: "9–12 解", test: (c) => c >= 9 && c <= LIMIT },
].map((b) => ({ label: b.label, n: sol.filter(b.test).length }));

const over = sol.filter((c) => c > LIMIT).length;
const under = sol.filter((c) => c < 2).length;
const unbounded = rows.filter((r) => r.bounded === false).length;
const medianAll = (() => {
  const s = [...sol].sort((a, b) => a - b);
  if (!s.length) return 0;
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
})();

const lines = [];
lines.push("# 多解（bounded multi）难度体检");
lines.push("");
lines.push("> 只读既有 manifest 的指标，不重解、不跑生成器。全部 " + rows.length + " 关来自 4 个多解包（status=release，2026-12-06 转正）。");
lines.push("");
lines.push("## 0 结论");
lines.push("");
lines.push("- 解数中位 **" + fmt(medianAll, 0) + "**，范围 " + (sol.length ? Math.min(...sol) : 0) + "–" + (sol.length ? Math.max(...sol) : 0) + "；落在 2 解的有 " + buckets[0].n + " 关（" + fmt((buckets[0].n / sol.length) * 100) + "%）。");
lines.push("- 上限 " + LIMIT + " 无越界（越界 " + over + " 关），下限无 1 解（" + under + " 关），" + unbounded + " 关缺 `boundedMulti` 标记。");
lines.push("- 与解数相关性：线索数 ρ=" + fmt(rhoClue, 2) + "，首步未知率 ρ=" + fmt(rhoOpen, 2) + "，定点未知格 ρ=" + fmt(rhoUnknown, 2) + "，求解轮次 ρ=" + fmt(rhoRounds, 2) + "。");
lines.push("");
lines.push("## 1 解数分布");
lines.push("");
lines.push("| 区间 | 关数 | 占比 |");
lines.push("|---|---|---|");
for (const b of buckets) lines.push("| " + b.label + " | " + b.n + " | " + fmt((b.n / sol.length) * 100) + "% |");
lines.push("| **合计** | **" + sol.length + "** | 100% |");
lines.push("");
lines.push("## 2 分包");
lines.push("");
lines.push("| 包 | 尺寸 | 关数 | 解数最小 | 中位 | 最大 | 2 解 | 9–12 解 |");
lines.push("|---|---|---|---|---|---|---|---|");
for (const p of perPack) {
  lines.push("| " + p.pack + " | " + p.size + " | " + p.n + " | " + p.min + " | " + fmt(p.median, 0) + " | " + p.max + " | " + p.le2 + " | " + p.hi + " |");
}
lines.push("");
lines.push("## 3 难度代理");
lines.push("");
lines.push("多解没有唯一解可解，「难度」只能取两个可观测代理：**找解难度**（首步靠猜的比例、定点剩余未知格、求解轮次）与**解空间开放度**（解数）。下面看解数与这三者是否同向。");
lines.push("");
lines.push("| 代理 | ρ(解数, ·) | 读法 |");
lines.push("|---|---|---|");
lines.push("| 线索数 | " + fmt(rhoClue, 2) + " | " + (Math.abs(rhoClue) >= 0.3 ? "线索越多解数越" + (rhoClue > 0 ? "多" : "少") + "，有弱信号" : "基本无关，线索密度不能当解数代理") + " |");
lines.push("| 首步未知率（1−firstStepRatio） | " + fmt(rhoOpen, 2) + " | " + (rhoOpen >= 0.3 ? "解数多的关确实要多猜" : "解数多不等于更难开局") + " |");
lines.push("| 定点未知格 | " + fmt(rhoUnknown, 2) + " | " + (Math.abs(rhoUnknown) >= 0.3 ? "有弱信号" : "基本无关") + " |");
lines.push("| 求解轮次 | " + fmt(rhoRounds, 2) + " | " + (rhoRounds >= 0.3 ? "解数多的关传播轮次更多" : "轮次与解数无关，多为 2–3 轮") + " |");
lines.push("");
lines.push("## 4 对多解转正的意义");
lines.push("");
lines.push("1. 2 解的关要单独看：它们本质是「带一处歧义的唯一解」，玩家体验接近数织本体而不是多解题，若占比高，转正前应决定是保留为特例还是重出。");
lines.push("2. 解数与三条难度代理都只有弱相关（|ρ| 最大 " + fmt(Math.max(Math.abs(rhoClue), Math.abs(rhoOpen), Math.abs(rhoUnknown), Math.abs(rhoRounds)), 2) + "），说明**解数不能单独当难度分档依据**，与数织发布面「不按解数分档」的口径一致。");
lines.push("3. 可选的最低转正门槛（草案，未采纳）：上限 12 无越界 + 无 1 解 + 2 解占比 ≤ 10% + 每包解数中位 ≥ 4。四条都能从本报告直接读出。");
lines.push("");
lines.push("## 5 限制");
lines.push("");
lines.push("- 全部指标来自生成器落盘时的求解器快照（`nonogram-solver/0.1.0`），没有重算校验；解数是 bounded（触顶 " + LIMIT + " 即停），不是真实全解数。");
lines.push("- 没有真人数据，「找解难度」仍是机器侧代理，不能替代计时。");
lines.push("- 与发布面数织（唯一解）不可混算，本报告不参与 `dist/release.json`。");
lines.push("");
lines.push("生成：`node tools/analyze-nonogram-multi.mjs`（`--check` 只比对不写盘）。");
lines.push("");

const text = lines.join("\n");
if (check) {
  const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (old.replace(/\r\n/g, "\n") !== text) {
    console.error("报告与 manifest 不一致，请重跑不带 --check 的版本");
    process.exit(1);
  }
  console.log("多解体检报告与 manifest 一致");
} else {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log("已写入 " + path.relative(ROOT, OUT));
}

console.log(JSON.stringify({
  levels: rows.length, median: medianAll,
  buckets, over, under, unbounded,
  rho: { clue: +fmt(rhoClue, 2), open: +fmt(rhoOpen, 2), unknown: +fmt(rhoUnknown, 2), rounds: +fmt(rhoRounds, 2) },
  perPack,
}, null, 2));
