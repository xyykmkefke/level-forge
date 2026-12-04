#!/usr/bin/env node
// 全量复核：对每个推箱子包跑 forge verify（默认 2000 ms 预算），输出一张可复算的表。
// 用法：node tools/verify-collection.mjs [--json] [--only pack-09,pack-08]
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const json = args.includes("--json");
const onlyArg = args.indexOf("--only");
const only = onlyArg >= 0 && args[onlyArg + 1] ? args[onlyArg + 1].split(",") : null;

const packs = fs.readdirSync(path.join(ROOT, "levels", "sokoban"))
  .filter((n) => n.startsWith("pack-"))
  .filter((n) => (only ? only.includes(n) : true))
  .sort();

const rows = [];
for (const p of packs) {
  const dir = path.join("levels", "sokoban", p);
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join("tools", "forge.mjs"), "verify", dir], {
    cwd: ROOT, encoding: "utf8", maxBuffer: 32 * 1024 * 1024,
  });
  const ms = Date.now() - t0;
  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const i = out.indexOf("{");
  let parsed = null;
  if (i >= 0) {
    try { parsed = JSON.parse(out.slice(i)); } catch { parsed = null; }
  }
  if (!parsed) {
    rows.push({ pack: p, levels: null, problems: -1, rejected_by_budget: -1, seconds: +(ms / 1000).toFixed(1), error: "verify 输出无法解析" });
    continue;
  }
  rows.push({
    pack: p,
    levels: parsed.levels,
    problems: parsed.problems,
    rejected_by_budget: parsed.rejected_by_budget,
    seconds: +(ms / 1000).toFixed(1),
  });
}

const total = rows.reduce((s, r) => s + (r.levels || 0), 0);
const bad = rows.filter((r) => r.problems !== 0 || r.rejected_by_budget !== 0);

if (json) {
  console.log(JSON.stringify({ total_levels: total, packs: rows, failed: bad.length }, null, 2));
} else {
  console.log("包        关数  问题  超预算  耗时(s)");
  for (const r of rows) {
    console.log(`${r.pack.padEnd(9)} ${String(r.levels).padStart(4)}  ${String(r.problems).padStart(4)}  ${String(r.rejected_by_budget).padStart(6)}  ${String(r.seconds).padStart(6)}`);
  }
  console.log(`合计 ${rows.length} 包 / ${total} 关 → ${bad.length ? `FAIL（${bad.length} 包异常）` : "PASS"}`);
}

process.exit(bad.length ? 1 : 0);
