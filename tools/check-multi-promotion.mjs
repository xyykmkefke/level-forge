#!/usr/bin/env node
// candidate 多解包的转正门槛自检：读 manifest，按四条门槛逐包判 PASS/FAIL。
// 用法：node tools/check-multi-promotion.mjs [--strict]
// 默认永远退出 0（只是体检）；--strict 时有任一包不达标则退出 1。
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const DIR = path.join(ROOT, "levels", "nonogram-multi");
const LIMIT = 12;
const THRESH = { maxLe2Ratio: 0.15, minMedian: 4 };
const strict = process.argv.includes("--strict");

const packs = fs.readdirSync(DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name.startsWith("pack-"))
  .map((d) => d.name).sort();

const median = (a) => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const h = Math.floor(s.length / 2);
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
};

const results = [];
for (const p of packs) {
  const f = path.join(DIR, p, "manifest.json");
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  const ls = m.levels.filter((l) => !l.retired);
  const sol = ls.map((l) => l.metrics?.solutionCount ?? null);
  const counts = sol.filter((v) => v != null);
  const checks = [];
  const over = counts.filter((c) => c > LIMIT).length;
  const under = counts.filter((c) => c < 2).length;
  const le2 = counts.filter((c) => c === 2).length;
  const le2Ratio = counts.length ? le2 / counts.length : 1;
  const unbounded = ls.filter((l) => l.metrics?.boundedMulti !== true).length;
  const med = median(counts);

  checks.push({ id: "M1", label: "解数上限 " + LIMIT + " 无越界", ok: over === 0, detail: over + " 关越界" });
  checks.push({ id: "M2", label: "无 1 解", ok: under === 0, detail: under + " 关" });
  checks.push({ id: "M3", label: "2 解占比 ≤ " + THRESH.maxLe2Ratio * 100 + "%", ok: le2Ratio <= THRESH.maxLe2Ratio, detail: le2 + "/" + counts.length + " = " + (le2Ratio * 100).toFixed(1) + "%" });
  checks.push({ id: "M4", label: "每包解数中位 ≥ " + THRESH.minMedian, ok: med >= THRESH.minMedian, detail: "中位 " + med });
  checks.push({ id: "M5", label: "全部 boundedMulti", ok: unbounded === 0, detail: unbounded + " 关缺标记" });

  results.push({ pack: p, n: ls.length, median: med, le2Ratio, checks, pass: checks.every((c) => c.ok) });
}

let bad = 0;
for (const r of results) {
  const tag = r.pass ? "PASS" : "FAIL";
  if (!r.pass) bad++;
  console.log(r.pack + "  " + r.n + " 关  " + tag);
  for (const c of r.checks) console.log("  [" + (c.ok ? "ok" : "!!") + "] " + c.id + " " + c.label + " —— " + c.detail);
}
console.log("");
console.log("合计 " + results.length + " 包 / " + results.reduce((s, r) => s + r.n, 0) + " 关，不达标 " + bad + " 包。");
console.log("门槛：上限 " + LIMIT + " 无越界 / 无 1 解 / 2 解占比 ≤ " + THRESH.maxLe2Ratio * 100 + "% / 每包中位 ≥ " + THRESH.minMedian + " / 全部 boundedMulti。");
if (bad) console.log("不达标包维持 candidate，不转正；细则见 docs/多解-转正门槛-2026-12-06.md。");

if (strict && bad) process.exit(1);
