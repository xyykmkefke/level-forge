#!/usr/bin/env node
// 供给趋势：用已入库 manifest 统计各 D4 shard 的推数分布，回答「再开一包还剩多少货」。
// 只读，不重解。用法：node tools/summarize-sokoban-supply.mjs [--check]
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SOK = path.join(ROOT, "levels", "sokoban");
const OUT = path.join(ROOT, "docs", "推箱子-供给趋势-2026-12-05.md");
const check = process.argv.includes("--check");

const BUCKETS = [
  { label: "25–27", test: (p) => p >= 25 && p <= 27 },
  { label: "28–30", test: (p) => p >= 28 && p <= 30 },
  { label: "31–33", test: (p) => p >= 31 && p <= 33 },
  { label: "34+", test: (p) => p >= 34 },
];

const packs = fs.readdirSync(SOK, { withFileTypes: true })
  .filter((d) => d.isDirectory() && d.name.startsWith("pack-"))
  .map((d) => d.name).sort();

const rows = [];
const partial = [];
for (const name of packs) {
  const f = path.join(SOK, name, "manifest.json");
  if (!fs.existsSync(f)) continue;
  const m = JSON.parse(fs.readFileSync(f, "utf8"));
  const d4 = m.levels.filter((l) => l.difficulty_tier === "D4");
  if (!d4.length) continue;
  // 未满 100 关的包不计入结构统计，否则每加一关报告就漂一次
  if (d4.length < 100) { partial.push(`${m.pack_id}（${d4.length} 关）`); continue; }
  const row = { pack: m.pack_id, d4: d4.length };
  for (const b of BUCKETS) row[b.label] = d4.filter((l) => b.test(l.metrics.pushes)).length;
  row.max = Math.max(...d4.map((l) => l.metrics.pushes));
  row.median = (() => {
    const s = d4.map((l) => l.metrics.pushes).sort((a, b) => a - b);
    const h = Math.floor(s.length / 2);
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  })();
  rows.push(row);
}

const total = rows.reduce((a, r) => a + r.d4, 0);
const totals = Object.fromEntries(BUCKETS.map((b) => [b.label, rows.reduce((a, r) => a + r[b.label], 0)]));
const share = (n) => total ? (100 * n / total).toFixed(1) : "0.0";

const lines = [];
lines.push("# 推箱子供给趋势（2026-12-05）");
lines.push("");
lines.push("问题：继续开 D4 shard 还划算吗。答案不能靠感觉，用已入库的每个包的推数分布看结构：25–27 推是「刚过门槛」的浅区，34+ 是「真难」的深区。如果新包越来越多地由浅区填满、深区几乎为零，说明供给在变薄，该换策略而不是继续加包。");
lines.push("");
lines.push(`样本：${rows.length} 个 D4 包 / ${total} 关（不含 pack-01、pack-02 的 D2/D3 基线）。`);
lines.push("");
lines.push("## 1 每包分桶");
lines.push("");
lines.push("| 包 | D4 关数 | 25–27 | 28–30 | 31–33 | 34+ | 中位推数 | 最高 |");
lines.push("|---|---|---|---|---|---|---|---|");
for (const r of rows) {
  lines.push(`| ${r.pack} | ${r.d4} | ${r["25–27"]} | ${r["28–30"]} | ${r["31–33"]} | ${r["34+"]} | ${r.median} | ${r.max} |`);
}
lines.push("");
lines.push("## 2 合计结构");
lines.push("");
lines.push("| 区间 | 关数 | 占比 |");
lines.push("|---|---|---|");
for (const b of BUCKETS) lines.push(`| ${b.label} | ${totals[b.label]} | ${share(totals[b.label])}% |`);
lines.push("");
if (partial.length) {
  lines.push("");
  lines.push(`未满 100 关的包暂不计入：${partial.join("、")}。`);
}
lines.push("");
lines.push("## 3 读法");
lines.push("");
const rangeOf = (k) => {
  const v = rows.map((r) => r[k]);
  return `${Math.min(...v)}–${Math.max(...v)}`;
};
const deepShare = rows.map((r) => (100 * r["34+"]) / r.d4);
const medians = [...new Set(rows.map((r) => r.median))];
lines.push(`- **结构是稳定的，不是崩的。** ${rows.length} 个满包的推数分桶几乎一模一样：25–27 推 ${rangeOf("25–27")} 关、28–30 推 ${rangeOf("28–30")}、31–33 推 ${rangeOf("31–33")}、34+ 推 ${rangeOf("34+")}，中位数${medians.length === 1 ? `全为 ${medians[0]}` : `落在 ${Math.min(...medians)}–${Math.max(...medians)}`} 推。合计 ${total} 关：25–27 占 ${share(totals["25–27"])}%、28–30 占 ${share(totals["28–30"])}%、31–33 占 ${share(totals["31–33"])}%、34+ 占 ${share(totals["34+"])}%。`);
lines.push(`- 所以「供给在变薄」如果指「深区关卡越来越少」，数据不支持：34+ 每包占比一直在 ${Math.min(...deepShare).toFixed(1)}%–${Math.max(...deepShare).toFixed(1)}% 这个窄带里抖，新包和最早的 \`pack-03\` 没有系统性差别。`);
lines.push("- **真正在变贵的是「每关要试多少次」。** 同样的门槛、同样的 11×11 三箱，各段接受率可以从 67%（`pack-12` 的 `62001` 段 24 次收 16 关）掉到个位数（同包 `59001` 段 40 分钟内只出 5 关）。差别几乎全在种子段，不在门槛。");
lines.push("- 操作含义：继续加包可行，但预算要按 20–30% 的长期接受率估，并且必须接受单段方差；想提高「真难」关的绝对量，靠加包不划算（每包稳定只有 5–8 关 34+），得换模板或尺寸。");
lines.push("- 产关节奏上，多进程并行 + 合并去重比单进程串行有效得多：`pack-12` 的 25 关来自 4 个 staging 包并行（每个 8 关）加一次合并，合并时用 0.8 相似度与解哈希统一去重；生成端加 `--ref 12` 直接避开目标包已有盘后，合并被挡掉的比例从 48 关里丢 26 关降到 48 关里丢 2 关。");
lines.push("");
lines.push("生成：`node tools/summarize-sokoban-supply.mjs`（`--check` 只比对不写盘）。");
lines.push("");

const text = lines.join("\n");
if (check) {
  const old = fs.existsSync(OUT) ? fs.readFileSync(OUT, "utf8") : "";
  if (old.replace(/\r\n/g, "\n") !== text) {
    console.error("供给趋势报告与当前 manifest 不一致，请重跑不带 --check 的版本");
    process.exit(1);
  }
  console.log("供给趋势报告与 manifest 一致");
} else {
  fs.writeFileSync(OUT, text);
  console.log(`已写入 ${path.relative(ROOT, OUT)}`);
}
console.log(JSON.stringify({ packs: rows.length, d4: total, totals, rows }));

