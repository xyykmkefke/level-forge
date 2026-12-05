#!/usr/bin/env node
// 集级门禁：把「包级 check 都过」升级成「整集自洽」。只读仓库，不改文件。
// 用法：node tools/gate-collection.mjs [--json]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(import.meta.dirname, "..");
const TYPES = ["nonogram", "nonogram-multi", "sokoban", "sudoku"];
const TIER_STEPS = { sokoban: [8, 14, 24, 40], nonogram: null, "nonogram-multi": null, sudoku: null };
const MAX_LEVELS_PER_SHARD = 100;

const issues = [];
const add = (level, id, msg, details) => issues.push({ level, id, msg, details });

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

// ---------- 收集 ----------
const packs = [];
for (const type of TYPES) {
  const dir = path.join(ROOT, "levels", type);
  if (!fs.existsSync(dir)) continue;
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith("pack-")) continue;
    const base = path.join(dir, name);
    const manifestPath = path.join(base, "manifest.json");
    if (!fs.existsSync(manifestPath)) {
      add("block", `missing-manifest:${type}/${name}`, "包目录存在但没有 manifest.json");
      continue;
    }
    const manifest = readJson(manifestPath);
    const reportPath = path.join(base, "report.json");
    packs.push({ type, name, base, manifest, report: fs.existsSync(reportPath) ? readJson(reportPath) : null });
  }
}

// ---------- 1 包内自洽 ----------
for (const p of packs) {
  const { type, name, manifest } = p;
  const tag = `${type}/${name}`;
  if (manifest.level_count !== manifest.levels.length) {
    add("block", `count:${tag}`, `manifest.level_count=${manifest.level_count} 与 levels 实际 ${manifest.levels.length} 不一致`);
  }
  if (manifest.levels.length > MAX_LEVELS_PER_SHARD) {
    add("block", `shard-overflow:${tag}`, `单 shard ${manifest.levels.length} 关，超过 ${MAX_LEVELS_PER_SHARD}`);
  }
  const ids = new Set();
  for (const l of manifest.levels) {
    if (ids.has(l.level_id)) add("block", `dup-id:${tag}`, `重复 level_id ${l.level_id}`);
    ids.add(l.level_id);
  }
  const hashes = new Map();
  for (const l of manifest.levels) {
    if (!l.solution_hash) continue;
    if (hashes.has(l.solution_hash)) add("block", `dup-solution:${tag}`, `${l.level_id} 与 ${hashes.get(l.solution_hash)} 包内同解`);
    hashes.set(l.solution_hash, l.level_id);
  }

  // 答案条数
  const ansPath = path.join(ROOT, "answers", type, `${name}.json`);
  if (fs.existsSync(ansPath)) {
    const ans = readJson(ansPath);
    const keys = Object.keys(ans.answers || ans);
    const missing = manifest.levels.filter((l) => !keys.includes(l.level_id));
    const extra = keys.filter((k) => !ids.has(k));
    if (missing.length) add("block", `answer-missing:${tag}`, `${missing.length} 关无答案（例 ${missing[0].level_id}）`);
    if (extra.length) add("block", `answer-extra:${tag}`, `答案里有 ${extra.length} 个不存在的关（例 ${extra[0]}）`);
  } else {
    add("warn", `answer-absent:${tag}`, "该包无答案文件（研究/基线包可忽略）");
  }

  // tier 复算（推箱子用推数）
  const steps = TIER_STEPS[type];
  if (steps) {
    for (const l of manifest.levels) {
      const pushes = l.metrics?.pushes;
      if (typeof pushes !== "number") continue;
      let t = "D5";
      if (pushes <= steps[0]) t = "D1";
      else if (pushes <= steps[1]) t = "D2";
      else if (pushes <= steps[2]) t = "D3";
      else if (pushes <= steps[3]) t = "D4";
      if (l.difficulty_tier !== t) {
        add("block", `tier:${tag}:${l.level_id}`, `写死 ${l.difficulty_tier}，按 ${pushes} 推应为 ${t}`);
      }
    }
  }

  // 包级门禁结论
  if (p.report) {
    if (p.report.summary.block > 0) add("block", `gate-block:${tag}`, `包级 check 有 ${p.report.summary.block} 条 block`);
    else if (p.report.summary.warn > 0) add("info", `gate-warn:${tag}`, `包级 check 有 ${p.report.summary.warn} 条 warn（已接受）`);
  } else {
    add("warn", `gate-report-missing:${tag}`, "缺 report.json，无法核对包级结论");
  }
}

// ---------- 2 跨包重复解 ----------
for (const type of TYPES) {
  const map = new Map();
  for (const p of packs.filter((x) => x.type === type)) {
    for (const l of p.manifest.levels) {
      if (!l.solution_hash) continue;
      if (!map.has(l.solution_hash)) map.set(l.solution_hash, []);
      map.get(l.solution_hash).push(`${p.name}/${l.level_id}`);
    }
  }
  let cross = 0;
  for (const [hash, refs] of map) {
    const packSet = new Set(refs.map((r) => r.split("/")[0]));
    if (packSet.size > 1) {
      cross++;
      // 数织 p01/p02 为历史复用，已知 150 次；推箱子 D4 包严格禁止
      add(type === "sokoban" ? "block" : "info", `cross-dupe:${type}:${hash.slice(7, 15)}`, `跨包同解：${refs.join(" = ")}`);
    }
  }
  if (cross === 0) add("info", `cross-dupe-clean:${type}`, "无跨包重复解");
}

// ---------- 3 PWA 一致性 ----------
const APP_FILES = {
  nonogram: "app/nonogram.html",
  "nonogram-multi": "app/nonogram-multi.html",
  sokoban: "app/sokoban.html",
};
for (const [type, rel] of Object.entries(APP_FILES)) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) { add("block", `pwa-missing:${type}`, `${rel} 不存在`); continue; }
  const text = fs.readFileSync(file, "utf8");
  const m = text.match(/const DATA = (\{[\s\S]*?\});\n/);
  if (!m) { add("block", `pwa-data:${type}`, `${rel} 里找不到内联 DATA`); continue; }
  const data = JSON.parse(m[1]);
  const inApp = new Map();
  for (const e of data.packs) {
    const id = e.pack || e.pack_id;
    const total = e.total ?? e.total_count;
    const levels = e.levels || [];
    inApp.set(id, { total, levels: levels.length, gate: e.gate });
  }
  const disk = new Map(packs.filter((p) => p.type === type).map((p) => [`${type}-${p.name}`, p]));
  for (const [id, d] of disk) {
    const a = inApp.get(id);
    if (!a) { add("block", `pwa-missing-pack:${type}:${id}`, "磁盘有该包，PWA 未收录"); continue; }
    if (a.levels > d.manifest.levels.length || a.total > d.manifest.level_count) {
      add("block", `pwa-count:${type}:${id}`, `PWA ${a.levels}/${a.total} 超过磁盘 ${d.manifest.levels.length}/${d.manifest.level_count}`);
    } else if (a.levels < d.manifest.levels.length) {
      add("warn", `pwa-subset:${type}:${id}`, `PWA 只收 ${a.levels}/${d.manifest.levels.length} 关（子集发布）`);
    }
    const rep = d.report?.summary;
    if (rep && a.gate) {
      if (a.gate.block !== rep.block || a.gate.warn !== rep.warn || a.gate.pass !== rep.passed) {
        add("block", `pwa-gate:${type}:${id}`, `PWA 门禁 ${JSON.stringify(a.gate)} 与 report ${JSON.stringify(rep)} 不一致`);
      }
    }
    inApp.delete(id);
  }
  for (const id of inApp.keys()) add("block", `pwa-orphan:${type}:${id}`, "PWA 收录了磁盘上不存在的包");
  const size = Buffer.byteLength(text);
  add("info", `pwa-size:${type}`, `${rel} ${size} B`);
}

// ---------- 4 索引覆盖 ----------
const idxPath = path.join(ROOT, "index", "solution-hashes.json");
if (fs.existsSync(idxPath)) {
  const idx = readJson(idxPath);
  const values = Object.values(idx);
  const byHash = new Set(Object.keys(idx));
  let missing = 0;
  for (const p of packs) {
    for (const l of p.manifest.levels) {
      if (!l.solution_hash) continue;
      if (!byHash.has(l.solution_hash)) missing++;
    }
  }
  if (missing) add("block", "index-missing", `${missing} 关的 solution_hash 不在索引里`);
  else add("info", "index-cover", `索引覆盖全部 ${packs.reduce((s, p) => s + p.manifest.levels.length, 0)} 关`);
} else {
  add("block", "index-absent", "index/solution-hashes.json 不存在");
}

// ---------- 5 资产包 ----------
for (const p of packs) {
  const bundleId = `${p.type}-${p.name}`;
  const dir = path.join(ROOT, "dist", bundleId);
  if (!fs.existsSync(dir)) { add("info", `dist-absent:${bundleId}`, "未导出资产包"); continue; }
  const bundlePath = path.join(dir, "bundle.json");
  if (!fs.existsSync(bundlePath)) { add("block", `bundle-missing:${bundleId}`, "资产目录存在但无 bundle.json"); continue; }
  const bundle = readJson(bundlePath);
  const n = bundle.levels?.length ?? bundle.count ?? 0;
  if (n !== p.manifest.level_count) add("block", `bundle-count:${bundleId}`, `bundle ${n} 关，manifest ${p.manifest.level_count}`);
  const sumsPath = path.join(dir, "SHA256SUMS");
  if (fs.existsSync(sumsPath)) {
    const line = fs.readFileSync(sumsPath, "utf8").trim().split(/\r?\n/)[0];
    const expect = line.split(/\s+/)[0];
    if (expect !== sha256(bundlePath)) add("block", `bundle-sha:${bundleId}`, "SHA256SUMS 与 bundle.json 实际哈希不符");
  } else {
    add("warn", `bundle-sums:${bundleId}`, "缺 SHA256SUMS");
  }
  if (bundle.answers || bundle.solutions) add("block", `bundle-leak:${bundleId}`, "bundle 里出现了答案字段");
  // G15：资产包必须带出门禁摘要。先 export 后 check 会产出 gate:null 的包，发布面看起来「没结论」。
  if (!bundle.gate) {
    add("block", `bundle-gate-absent:${bundleId}`, "bundle 的 gate 是 null（先 export 后 check 的顺序错误），需 check --write 后重导");
  } else if (p.report) {
    const g = bundle.gate, s = p.report.summary;
    if (g.block !== s.block || g.warn !== s.warn || (g.passed === true) !== (s.passed === true)) {
      add("block", `bundle-gate-stale:${bundleId}`, `bundle 门禁 ${g.block}/${g.warn}/${g.passed} 与 report ${s.block}/${s.warn}/${s.passed} 不一致`);
    }
  }

  // G16：曲线表须与 manifest 对齐。推箱子过去套用数织表头，rounds/backtracks 恒为 0，
  // 曲线读不出任何难度信息，这里把「表头对不对」也纳入门禁，防止再退回去。
  const curvePath = path.join(ROOT, "levels", p.type, p.name, "curve.csv");
  if (!fs.existsSync(curvePath)) {
    add("block", `curve-missing:${bundleId}`, "缺 curve.csv");
  } else {
    const lines = fs.readFileSync(curvePath, "utf8").trim().split(/\r?\n/);
    const cols = (lines[0] || "").split(",");
    const need = ["sokoban", "sokoban-multi"].includes(p.type) ? ["pushes", "boxes", "nodes"] : ["rounds", "backtracks"];
    const lack = need.filter((c) => !cols.includes(c));
    if (lack.length) add("block", `curve-columns:${bundleId}`, `curve 表头缺 ${lack.join("/")}（当前 ${lines[0]}）`);
    if (lines.length - 1 !== p.manifest.levels.length) {
      add("block", `curve-count:${bundleId}`, `curve ${lines.length - 1} 行，manifest ${p.manifest.levels.length} 关`);
    }
  }

}

// ---------- 汇总 ----------
const counts = { block: 0, warn: 0, info: 0 };
for (const i of issues) counts[i.level]++;
const ok = counts.block === 0;
const summary = {
  packs: packs.length,
  levels: packs.reduce((s, p) => s + p.manifest.levels.length, 0),
  by_type: Object.fromEntries(TYPES.map((t) => [t, packs.filter((p) => p.type === t).length])),
  counts,
  passed: ok,
};
if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ summary, issues }, null, 2));
} else {
  console.log(`集级门禁：${packs.length} 包 / ${summary.levels} 关 → ${ok ? "PASS" : "FAIL"}（block ${counts.block} / warn ${counts.warn} / info ${counts.info}）`);
  for (const i of issues.filter((x) => x.level !== "info")) {
    console.log(`  [${i.level.toUpperCase()}] ${i.msg}`);
  }
}
process.exit(ok ? 0 : 1);

