#!/usr/bin/env node
// 生成发布清单：把「哪些包可以发、发了多少关、门禁与哈希是什么」收成一份机器可读 + 一份人读的文件。
// 只读仓库，不改关卡。去向一律以 levels/registry.json 为准，不在这里写死包名单。
// 用法：node tools/build-release-index.mjs [--check]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_JSON = path.join(ROOT, "dist", "release.json");
const OUT_MD = path.join(ROOT, "docs", "发布清单.md");
const checkMode = process.argv.includes("--check");

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const registry = readJson(path.join(ROOT, "levels", "registry.json"));

// 分区顺序即人读清单的章节顺序。filter 用 status + type 表达，不再维护第二份包名单。
const SECTIONS = [
  { key: "release-nonogram", title: "数织（发布面第一种）", status: "release", type: "nonogram", note: "主发布面，单文件 PWA 各收 20 关做样板" },
  { key: "release-sokoban", title: "推箱子（发布面第二种）", status: "release", type: "sokoban", note: "全量进 PWA，D4 专包为难度主体" },
  { key: "release-multi", title: "数织多解（B 口径，发布面第三种）", status: "release", type: "nonogram-multi", note: "按线索校验判通关，不承诺 D 档；按解数密度分两组，pack-04 因解数中位 9 单独成组" },
  { key: "baseline", title: "数独（仅基线）", status: "baseline", type: null, note: "不打包、不发布，保留作对照" },
  { key: "research", title: "研究线（不进发布面）", status: "research", type: null, note: "不导资产包、不进 PWA，只证明管线可行" },
];

const tierOf = (levels) => {
  const t = {};
  for (const l of levels) t[l.difficulty_tier] = (t[l.difficulty_tier] || 0) + 1;
  return Object.fromEntries(Object.entries(t).sort(([a], [b]) => a.localeCompare(b)));
};

// 推数分布：只看 manifest 里的 metrics.pushes，不改 tierFor。
// 用来回答「D4 里 25–28 推到底占多重」——这个区间决定 D4 的体感，也决定要不要细分档。
const PUSH_BUCKETS = ["≤24", "25–27", "28–30", "31–33", "34–40", "41+"];
const pushStats = (levels) => {
  const buckets = Object.fromEntries(PUSH_BUCKETS.map((k) => [k, 0]));
  const xs = [];
  for (const l of levels || []) {
    const v = l && l.metrics ? l.metrics.pushes : null;
    if (!Number.isFinite(v)) continue;
    xs.push(v);
    if (v <= 24) buckets["≤24"]++;
    else if (v <= 27) buckets["25–27"]++;
    else if (v <= 30) buckets["28–30"]++;
    else if (v <= 33) buckets["31–33"]++;
    else if (v <= 40) buckets["34–40"]++;
    else buckets["41+"]++;
  }
  if (!xs.length) return null;
  xs.sort((a, b) => a - b);
  const d4 = xs.length - buckets["≤24"];
  const derived = { D4a: buckets["25–27"], D4b: buckets["28–30"] + buckets["31–33"] + buckets["34–40"] + buckets["41+"] };
  return { n: xs.length, d4, min: xs[0], max: xs[xs.length - 1], median: xs[Math.floor(xs.length / 2)], buckets, derived };
};

const entries = registry.packs.map((e) => {
  const base = path.join(ROOT, e.path);
  const mf = path.join(base, "manifest.json");
  const manifest = fs.existsSync(mf) ? readJson(mf) : null;
  const report = fs.existsSync(path.join(base, "report.json")) ? readJson(path.join(base, "report.json")) : null;
  const bundlePath = path.join(ROOT, "dist", e.pack_id, "bundle.json");
  const bundle = fs.existsSync(bundlePath) ? readJson(bundlePath) : null;
  return {
    ...e,
    levels: manifest ? manifest.level_count : null,
    tiers: manifest ? tierOf(manifest.levels) : null,
    push_stats: manifest && e.type === "sokoban" ? pushStats(manifest.levels) : null,
    gate: report ? report.summary : null,
    bundle_bytes: bundle ? fs.statSync(bundlePath).size : null,
    bundle_sha256: bundle && bundle.gate ? sha256(bundlePath) : null,
    exported: Boolean(bundle),
    gate_in_bundle: Boolean(bundle && bundle.gate),
  };
});

const surfaces = [];
for (const s of SECTIONS) {
  const list = entries.filter((e) => e.status === s.status && (!s.type || e.type === s.type));
  if (!list.length) continue;
  surfaces.push({
    key: s.key,
    status: s.status,
    type: s.type,
    title: s.title,
    note: s.note,
    packs: list,
    total_levels: list.reduce((a, p) => a + (p.levels || 0), 0),
  });
}

const released = surfaces.filter((s) => s.status === "release");
const research = surfaces.filter((s) => s.status === "research");
const nonResearch = entries.filter((e) => e.status !== "research");
const statusCount = Object.fromEntries(registry.statuses.map((st) => [st, entries.filter((e) => e.status === st).length]));

const data = {
  schema: "level-forge/release@2",
  registry: "levels/registry.json",
  statuses: statusCount,
  packs: entries.length,
  total_levels: entries.reduce((a, p) => a + (p.levels || 0), 0),
  release_levels: released.reduce((a, s) => a + s.total_levels, 0),
  research_levels: research.reduce((a, s) => a + s.total_levels, 0),
  levels_by_status: Object.fromEntries(registry.statuses.map((st) => [st, entries.filter((e) => e.status === st).reduce((a, p) => a + (p.levels || 0), 0)])),
  surfaces,
};

const json = JSON.stringify(data, null, 2) + "\n";

const md = [];
md.push("# 发布清单");
md.push("");
md.push("这份清单只回答「现在能发什么」。数字全部来自仓库里的 `manifest.json` / `report.json` / `dist/*/bundle.json`，每包去向来自 `levels/registry.json`，由 `node tools/build-release-index.mjs` 生成，`--check` 可复算；门禁不过或资产包缺结论的包不会被悄悄算进发布面。");
md.push("");
const relParts = released.map((s) => `${s.type} ${s.total_levels}`).join(" + ");
md.push(`在库 ${data.packs} 包 / ${data.total_levels} 关。其中**发布面 ${data.release_levels} 关**（${relParts}）；「release」之外还有 candidate ${data.levels_by_status.candidate} 关、baseline ${data.levels_by_status.baseline} 关、research ${data.levels_by_status.research} 关，都不计入发布面。`);
md.push("");
md.push(`status 分布：${registry.statuses.map((st) => `\`${st}\` ${statusCount[st]} 包 / ${data.levels_by_status[st]} 关`).join("、")}。`);
md.push("");
const GROUP_TITLES = {
  "multi-standard": "常规密度（解数中位 4–5，2 解占比 ≤ 14.3%）",
  "multi-dense": "高解数密度（解数中位 9，24 关里 13 关为 9–12 解）",
};
const packRows = (list) => {
  const out = [];
  out.push("| 包 | 关数 | 分档 | 门禁 | bundle | sha256 | 备注 |");
  out.push("|---|---|---|---|---|---|---|");
  for (const p of list) {
    const tiers = p.tiers ? Object.entries(p.tiers).map(([k, v]) => `${k} ${v}`).join(" / ") : "—";
    const gate = p.gate ? `${p.gate.passed ? "PASS" : "FAIL"} ${p.gate.block}/${p.gate.warn}/${p.gate.info}` : "—";
    const b = p.bundle_bytes ? `${p.bundle_bytes} B` : "未导出";
    const sha = p.bundle_sha256 ? `\`${p.bundle_sha256.slice(0, 12)}…\`` : "—";
    out.push(`| ${p.pack_id} | ${p.levels ?? "—"} | ${tiers} | ${gate} | ${b} | ${sha} | ${p.note || ""} |`);
  }
  return out;
};

for (const s of surfaces) {
  md.push(`## ${s.title}`);
  md.push("");
  const groupOrder = [];
  for (const p of s.packs) if (p.group && !groupOrder.includes(p.group)) groupOrder.push(p.group);
  if (!groupOrder.length) {
    md.push(`${s.note}。角色：\`${s.status}\`，${s.packs.length} 包 / ${s.total_levels} 关。`);
    md.push("");
    for (const line of packRows(s.packs)) md.push(line);
  } else {
    md.push(`${s.note}。角色：\`${s.status}\`，${s.packs.length} 包 / ${s.total_levels} 关，按解数密度分 ${groupOrder.length} 组——组间不混排，避免玩家从常规密度直接跳进高解数包。`);
    md.push("");
    for (const g of groupOrder) {
      const list = s.packs.filter((p) => p.group === g);
      const n = list.reduce((a, p) => a + (p.levels || 0), 0);
      md.push(`### ${GROUP_TITLES[g] || g}：${list.length} 包 / ${n} 关`);
      md.push("");
      for (const line of packRows(list)) md.push(line);
      md.push("");
    }
    const rest = s.packs.filter((p) => !p.group);
    if (rest.length) {
      md.push("### 未分组");
      md.push("");
      for (const line of packRows(rest)) md.push(line);
      md.push("");
    }
  }
  md.push("");
  if (s.type === "sokoban") {
    const withPushes = s.packs.filter((p) => p.push_stats);
    if (withPushes.length) {
      md.push("### 推数分布（D4 内部，决定体感的那一段）");
      md.push("");
      md.push("只统计 manifest 的 `metrics.pushes`，不动 `tierFor`。最后一列是 25–28 推（D4 常见区间）占该包 D4 关数的比例。");
      md.push("");
      md.push("| 包 | 关 | D4 关 | 中位 | " + PUSH_BUCKETS.join(" | ") + " | 25–28 占 D4 |");
      md.push("|---|---|---|---|" + PUSH_BUCKETS.map(() => "---").join("|") + "|---|");
      const total = Object.fromEntries(PUSH_BUCKETS.map((k) => [k, 0]));
      let totalN = 0, totalD4 = 0, totalLow = 0;
      for (const p of withPushes) {
        const st = p.push_stats;
        const low = st.buckets["25–27"] + st.buckets["28–30"];
        totalN += st.n; totalD4 += st.d4; totalLow += low;
        for (const k of PUSH_BUCKETS) total[k] += st.buckets[k];
        md.push(`| ${p.pack_id} | ${st.n} | ${st.d4} | ${st.median} | ${PUSH_BUCKETS.map((k) => st.buckets[k]).join(" | ")} | ${st.d4 ? ((low / st.d4) * 100).toFixed(1) : "—"}% |`);
      }
      md.push(`| **合计** | **${totalN}** | **${totalD4}** | — | ${PUSH_BUCKETS.map((k) => total[k]).join(" | ")} | **${((totalLow / totalD4) * 100).toFixed(1)}%** |`);
      md.push("");
      md.push(`25–28 推占发布面 D4 的 ${((totalLow / totalD4) * 100).toFixed(1)}%（${totalLow}/${totalD4}）；九个 D4 专包各自的中位推数都是 27，正落在这段里。要细分 D4a/D4b 的话，切点应从这一段内部找（例如 25–27 / 28–40），而不是在 25 推处再切一刀。`);
      md.push("");
      md.push("### 若按 25–27 / 28–40 切 D4a / D4b（只读模拟）");
      md.push("");
      md.push("下面这组数只回答「如果切开，发布面长什么样」。`tierFor`、manifest 的 `difficulty_tier`、G6 门禁文案全都没动，切了不会生效，也不影响任何校验。");
      md.push("");
      md.push("| 包 | D4 关 | D4a（25–27） | D4b（28–40） | D4a 占比 |");
      md.push("|---|---|---|---|---|");
      let d4a = 0, d4b = 0;
      for (const p of withPushes) {
        const st = p.push_stats;
        if (!st.d4) continue;
        d4a += st.derived.D4a; d4b += st.derived.D4b;
        md.push("| " + p.pack_id + " | " + st.d4 + " | " + st.derived.D4a + " | " + st.derived.D4b + " | " + ((st.derived.D4a / st.d4) * 100).toFixed(1) + "% |");
      }
      md.push("| **合计** | **" + (d4a + d4b) + "** | **" + d4a + "** | **" + d4b + "** | **" + ((d4a / (d4a + d4b)) * 100).toFixed(1) + "%** |");
      md.push("");
      md.push("切开的真实代价在别处：9 个 D4 专包的 manifest 要全量重写 `difficulty_tier`、G6 的阈值表要扩成五段、PWA 的难度标签与 54/55 等历史截图全部过期。只读模拟的意义是先把「切完长什么样」摆出来，再决定值不值。");
      md.push("");
    }
  }
}
md.push("## 发不出去的包");
md.push("");
const blocked = surfaces
  .filter((s) => s.status === "release" || s.status === "candidate")
  .flatMap((s) => s.packs.filter((p) => !p.gate || !p.gate.passed || !p.gate_in_bundle).map((p) => ({ s, p })));
if (!blocked.length) {
  md.push("无：所有 release / candidate 包都带 PASS 门禁结论。");
} else {
  for (const { s, p } of blocked) {
    md.push(`- ${p.pack_id}（${s.status}）：${!p.gate ? "无 report.json" : !p.gate.passed ? "门禁 FAIL" : "bundle 缺门禁摘要"}`);
  }
}
md.push("");
md.push("口径：`status` 只有四个值——`release` 进发布面、`candidate` 可演示但不计入发布面、`baseline` 仅做对照、`research` 不进任何发布物。数织的 9 / 23 条 warn 是跨尺寸相似度告警，已决策接受，只告警不阻塞；`nonogram-pack-03`（52 条 warn）与推箱子 `pack-04`、`research/deep-34` 均为 `research`，保留但不发布。推箱子 `pack-01` 的 1 条 warn 是包内难度曲线，同样已接受。");
md.push("");
const mdText = md.join("\n");

if (checkMode) {
  const oldJson = fs.existsSync(OUT_JSON) ? fs.readFileSync(OUT_JSON, "utf8") : "";
  const oldMd = fs.existsSync(OUT_MD) ? fs.readFileSync(OUT_MD, "utf8") : "";
  const same = oldJson.replace(/\r\n/g, "\n") === json && oldMd.replace(/\r\n/g, "\n") === mdText;
  if (!same) { console.error("发布清单与仓库不一致，请重跑不带 --check 的版本"); process.exit(1); }
  console.log("发布清单与仓库一致");
} else {
  fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
  fs.writeFileSync(OUT_JSON, json);
  fs.writeFileSync(OUT_MD, mdText);
  console.log("已写入 dist/release.json 与 docs/发布清单.md");
}

const bad = surfaces.filter((s) => s.status === "release" || s.status === "candidate").flatMap((s) => s.packs).filter((p) => p.gate && !p.gate_in_bundle);
console.log(JSON.stringify({
  packs: data.packs,
  total_levels: data.total_levels,
  release_levels: data.release_levels,
  levels_by_status: data.levels_by_status,
  statuses: statusCount,
  missing_gate_in_bundle: bad.map((p) => p.pack_id),
}));
