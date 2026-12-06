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
const REGISTRY = readJson(path.join(ROOT, "levels", "registry.json"));
const regByKey = new Map(REGISTRY.packs.map((e) => [`${e.type}-${path.basename(e.path)}`, e.status]));
const PWA_STATUS = { nonogram: "release", "nonogram-multi": "release", sokoban: "release" };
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
  // PWA 收录口径跟着 registry 的 status 走：三个发布页都只收 release，
  // research / baseline 的包即使目录在磁盘上，也不该出现在发布页里。
  const wanted = PWA_STATUS[type];
  const disk = new Map(packs.filter((p) => p.type === type).map((p) => [`${type}-${p.name}`, p]));
  for (const [id, d] of disk) {
    const st = regByKey.get(id);
    const a = inApp.get(id);
    if (st !== wanted) {
      if (a) add("block", `pwa-should-exclude:${type}:${id}`, `status=${st || "未登记"} 的包不该出现在发布 PWA（本页只收 ${wanted}）`);
      inApp.delete(id);
      continue;
    }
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

// ---------- G17 / G18：包的去向登记表 ----------
// 以前「哪些包能发、哪些只是演练」散在文档和工具里的两份包名单，一改口径就漂。
// 现在唯一口径是 levels/registry.json：每个包必须有登记、登记必须指到真包，
// 而 status 要能对上实际产物（release/candidate 必须有 PASS 门禁 + 带门禁的资产包，
// research 不能留资产包，否则等于留了个随时能被误发的产物）。
const REG_PATH = path.join(ROOT, "levels", "registry.json");
const ALLOWED = ["release", "candidate", "baseline", "research"];
if (!fs.existsSync(REG_PATH)) {
  add("block", "registry-missing", "缺 levels/registry.json（包的去向登记表）");
} else {
  const reg = readJson(REG_PATH);
  const list = Array.isArray(reg.packs) ? reg.packs : [];
  if (!list.length) add("block", "registry-empty", "registry.packs 为空");
  const seenIds = new Set();
  const seenPaths = new Set();
  for (const e of list) {
    const tag = e.pack_id || e.path;
    if (!e.pack_id || !e.type || !e.path) {
      add("block", `registry-shape:${tag}`, "登记项缺 pack_id / type / path");
      continue;
    }
    if (seenIds.has(e.pack_id)) add("block", `registry-dup:${e.pack_id}`, "registry 里重复登记");
    seenIds.add(e.pack_id);
    seenPaths.add(e.path.replace(/\\/g, "/"));
    if (!ALLOWED.includes(e.status)) add("block", `registry-status:${e.pack_id}`, `status=${e.status} 不在 ${ALLOWED.join("/")}`);
    const base = path.join(ROOT, e.path);
    const mf = path.join(base, "manifest.json");
    if (!fs.existsSync(mf)) { add("block", `registry-nopack:${e.pack_id}`, `登记路径 ${e.path} 下没有 manifest.json`); continue; }
    const m = readJson(mf);
    if (m.pack_id !== e.pack_id) add("block", `registry-id-mismatch:${e.pack_id}`, `manifest.pack_id=${m.pack_id} 与登记不一致`);

    const bundleId = e.pack_id;
    const distDir = path.join(ROOT, "dist", bundleId);
    const reportPath = path.join(base, "report.json");
    const report = fs.existsSync(reportPath) ? readJson(reportPath) : null;
    if (e.status === "release" || e.status === "candidate") {
      if (!report) add("block", `status-no-report:${bundleId}`, `${e.status} 包缺 report.json`);
      else if (!report.summary || report.summary.passed !== true) add("block", `status-gate-fail:${bundleId}`, `${e.status} 包门禁未通过`);
      const bp = path.join(distDir, "bundle.json");
      if (!fs.existsSync(bp)) add("block", `status-no-bundle:${bundleId}`, `${e.status} 包没有资产包`);
      else if (!readJson(bp).gate) add("block", `status-bundle-no-gate:${bundleId}`, `${e.status} 包的 bundle 缺门禁摘要`);
    }
    if (e.status === "research" && fs.existsSync(distDir)) {
      add("block", `research-has-bundle:${bundleId}`, "research 包留了 dist 资产包，等于留了个可误发的产物");
    }
  }
  // 反向：磁盘上的包必须在表里
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const abs = path.join(dir, ent.name);
      if (fs.existsSync(path.join(abs, "manifest.json"))) {
        const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
        if (!seenPaths.has(rel)) add("block", `registry-unlisted:${rel}`, "包目录存在但 registry 没有登记");
      } else {
        walk(abs);
      }
    }
  };
  for (const t of TYPES) walk(path.join(ROOT, "levels", t));
}

// ---------- G19：资产包必须是当前 manifest 导出的，不是上一版 ----------
// 换关/改档之后忘了重导 bundle，G18 只会看见「有 bundle、有 gate」就放过，
// 结果发布面拿的是旧关卡。这里逐关比 solution_hash 与 difficulty_tier，并核对关数、包号与门禁数字。
{
  const reg = fs.existsSync(REG_PATH) ? readJson(REG_PATH) : { packs: [] };
  let stale = 0;
  for (const e of reg.packs || []) {
    if (e.status !== "release" && e.status !== "candidate") continue;
    const bp = path.join(ROOT, "dist", e.pack_id, "bundle.json");
    const mf = path.join(ROOT, e.path, "manifest.json");
    if (!fs.existsSync(bp) || !fs.existsSync(mf)) continue;
    const b = readJson(bp);
    const m = readJson(mf);
    const tag = e.pack_id;
    if (b.pack_id !== tag) {
      add("block", `bundle-id:${tag}`, `bundle.pack_id=${b.pack_id} 与登记不一致`);
      continue;
    }
    if ((b.level_count ?? 0) !== (m.level_count ?? 0)) {
      add("block", `bundle-count:${tag}`, `bundle ${b.level_count} 关 ≠ manifest ${m.level_count} 关`);
      stale++;
      continue;
    }
    const byId = new Map((b.levels || []).map((l) => [l.level_id, l]));
    const diff = [];
    for (const l of m.levels) {
      const x = byId.get(l.level_id);
      if (!x) { diff.push(`${l.level_id}缺`); continue; }
      if (x.solution_hash !== l.solution_hash) diff.push(`${l.level_id}解哈希`);
      else if (x.difficulty_tier !== l.difficulty_tier) diff.push(`${l.level_id}档位`);
    }
    if (diff.length) {
      add("block", `bundle-stale:${tag}`, `资产包与 manifest 不一致（${diff.length} 处：${diff.slice(0, 3).join("、")}${diff.length > 3 ? " …" : ""}），需重跑 export-pack`);
      stale++;
    }
  }
  if (!stale) add("info", "bundle-fresh", "release/candidate 资产包与 manifest 逐关一致");
}

// ---------- G20：PWA 内联关卡必须对得上当前 manifest ----------
// G9 只核对关数与门禁数字，不看具体是哪几关。换关后只重建了 bundle、没重建 PWA，
// 页面照样 PASS，玩家玩到的是旧题面。这里逐关比 level_id、solution_hash、档位（推箱子比 pushes）。
{
  const reg = fs.existsSync(REG_PATH) ? readJson(REG_PATH) : { packs: [] };
  const regBy = new Map((reg.packs || []).map((e) => [`${e.type}/${path.basename(e.path)}`, e]));
  let checkedPacks = 0, badPacks = 0;
  for (const [type, rel] of Object.entries(APP_FILES)) {
    const file = path.join(ROOT, rel);
    if (!fs.existsSync(file)) continue;
    const m = fs.readFileSync(file, "utf8").match(/const DATA = (\{[\s\S]*?\});\n/);
    if (!m) continue;
    const data = JSON.parse(m[1]);
    for (const pk of data.packs || []) {
      const id = pk.pack || pk.pack_id;
      const shortId = id.startsWith(type + "-") ? id.slice(type.length + 1) : id;
      const entry = regBy.get(`${type}/${shortId}`);
      const mf = entry ? path.join(ROOT, entry.path, "manifest.json") : null;
      if (!mf || !fs.existsSync(mf)) continue;
      checkedPacks++;
      const man = readJson(mf);
      const byId = new Map(man.levels.map((l) => [l.level_id, l]));
      const diff = [];
      for (const l of pk.levels || []) {
        const src = byId.get(l.level_id);
        if (!src) { diff.push(`${l.level_id}不在manifest`); continue; }
        const pwaHash = l.solution_hash;
        if (pwaHash && src.solution_hash && pwaHash !== src.solution_hash) diff.push(`${l.level_id}解哈希`);
        const pwaTier = l.difficulty_tier || l.tier;
        if (pwaTier && src.difficulty_tier && pwaTier !== src.difficulty_tier) diff.push(`${l.level_id}档位`);
        const pwaPush = l.pushes;
        if (Number.isFinite(pwaPush) && src.metrics && Number.isFinite(src.metrics.pushes) && pwaPush !== src.metrics.pushes) diff.push(`${l.level_id}推数`);
      }
      if (diff.length) {
        badPacks++;
        add("block", `pwa-stale:${type}:${id}`, `PWA 内联关卡与 manifest 不一致（${diff.length} 处：${diff.slice(0, 3).join("、")}${diff.length > 3 ? " …" : ""}），需重跑 build-pwa`);
      }
    }
  }
  if (checkedPacks && !badPacks) add("info", "pwa-fresh", `${checkedPacks} 个 PWA 关卡集与 manifest 逐关一致`);
}

// ---------- G21：research 包的复检台账 ----------
// research 包不进发布面，也就不进任何常跑校验，放久了会悄悄腐烂（求解器换代、题面失效）。
// 台账记「上次 check+verify 全过的日期与求解器版本」，这里按 max_age_days 和版本比对，只 warn 不 block。
{
  const FRESH_PATH = path.join(ROOT, "levels", "research-freshness.json");
  const reg = fs.existsSync(REG_PATH) ? readJson(REG_PATH) : { packs: [] };
  const researchPacks = (reg.packs || []).filter((e) => e.status === "research");
  if (researchPacks.length) {
    if (!fs.existsSync(FRESH_PATH)) {
      add("warn", "research-ledger-missing", "缺 levels/research-freshness.json，research 包没有复检台账");
    } else {
      const led = readJson(FRESH_PATH);
      const maxAge = Number(led.max_age_days) || 90;
      const byId = new Map((led.packs || []).map((p) => [p.pack_id, p]));
      const today = new Date();
      let stale = 0;
      for (const e of researchPacks) {
        const rec = byId.get(e.pack_id);
        const mf = path.join(ROOT, e.path, "manifest.json");
        if (!rec) { add("warn", `research-unledgered:${e.pack_id}`, "research 包没有复检记录"); stale++; continue; }
        byId.delete(e.pack_id);
        const cur = fs.existsSync(mf) ? readJson(mf).solver_version : null;
        if (cur && rec.solver_version && cur !== rec.solver_version) {
          add("warn", `research-solver-changed:${e.pack_id}`, `求解器 ${rec.solver_version} → ${cur}，需重跑 forge check + verify`);
          stale++;
          continue;
        }
        const days = Math.floor((today - new Date(rec.last_verified_at + "T00:00:00Z")) / 86400000);
        if (Number.isFinite(days) && days > maxAge) {
          add("warn", `research-stale:${e.pack_id}`, `上次复检 ${rec.last_verified_at}（${days} 天前，上限 ${maxAge} 天）`);
          stale++;
        }
      }
      for (const id of byId.keys()) add("warn", `research-ledger-orphan:${id}`, `台账里的包 ${id} 不存在或已不是 research`);
      if (!stale && !byId.size) add("info", "research-fresh", `${researchPacks.length} 个 research 包复检台账在期内`);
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

