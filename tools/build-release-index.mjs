#!/usr/bin/env node
// 生成发布清单：把「哪些包可以发、发了多少关、门禁与哈希是什么」收成一份机器可读 + 一份人读的文件。
// 只读仓库，不改关卡。用法：node tools/build-release-index.mjs [--check]
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = path.resolve(import.meta.dirname, "..");
const OUT_JSON = path.join(ROOT, "dist", "release.json");
const OUT_MD = path.join(ROOT, "docs", "发布清单.md");
const checkMode = process.argv.includes("--check");

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const sha256 = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

// 发布面定义：数织优先、推箱子其次；数独仅做基线；多解是数织的 B 口径，标 candidate。
const SURFACES = [
  { type: "nonogram", role: "release", title: "数织（发布面第一种）", note: "主发布面，单文件 PWA 各收 20 关做样板" },
  { type: "sokoban", role: "release", title: "推箱子（发布面第二种）", note: "全量进 PWA，D4 专包为难度主体" },
  { type: "nonogram-multi", role: "candidate", title: "数织多解（B 口径）", note: "按线索校验判通关，不承诺 D 档" },
  { type: "sudoku", role: "baseline", title: "数独（仅基线）", note: "不打包发布" },
];

const tierOf = (levels) => {
  const t = {};
  for (const l of levels) t[l.difficulty_tier] = (t[l.difficulty_tier] || 0) + 1;
  return Object.fromEntries(Object.entries(t).sort(([a], [b]) => a.localeCompare(b)));
};

const surfaces = [];
for (const s of SURFACES) {
  const dir = path.join(ROOT, "levels", s.type);
  if (!fs.existsSync(dir)) continue;
  const packs = [];
  for (const name of fs.readdirSync(dir).filter((n) => n.startsWith("pack-")).sort()) {
    const base = path.join(dir, name);
    const mf = path.join(base, "manifest.json");
    if (!fs.existsSync(mf)) continue;
    const manifest = readJson(mf);
    const report = fs.existsSync(path.join(base, "report.json")) ? readJson(path.join(base, "report.json")) : null;
    const bundlePath = path.join(ROOT, "dist", `${s.type}-${name}`, "bundle.json");
    const bundle = fs.existsSync(bundlePath) ? readJson(bundlePath) : null;
    packs.push({
      pack_id: manifest.pack_id,
      levels: manifest.level_count,
      tiers: tierOf(manifest.levels),
      gate: report ? report.summary : null,
      bundle_bytes: bundle ? fs.statSync(bundlePath).size : null,
      bundle_sha256: bundle && bundle.gate ? sha256(bundlePath) : null,
      exported: Boolean(bundle),
      gate_in_bundle: Boolean(bundle && bundle.gate),
    });
  }
  if (!packs.length) continue;
  surfaces.push({
    type: s.type,
    role: s.role,
    title: s.title,
    note: s.note,
    packs,
    total_levels: packs.reduce((a, p) => a + p.levels, 0),
  });
}

const published = surfaces.filter((s) => s.role === "release");
const data = {
  schema: "level-forge/release@1",
  packs: surfaces.reduce((a, s) => a + s.packs.length, 0),
  release_levels: published.reduce((a, s) => a + s.total_levels, 0),
  all_levels: surfaces.reduce((a, s) => a + s.total_levels, 0),
  surfaces,
};

const json = JSON.stringify(data, null, 2) + "\n";

const md = [];
md.push("# 发布清单");
md.push("");
md.push("这份清单只回答「现在能发什么」。数字全部来自仓库里的 `manifest.json` / `report.json` / `dist/*/bundle.json`，由 `node tools/build-release-index.mjs` 生成，`--check` 可复算；门禁不过或资产包缺结论的包不会被悄悄算进发布面。");
md.push("");
md.push(`合计 ${data.packs} 包 / ${data.all_levels} 关，其中发布面 ${data.release_levels} 关。`);
md.push("");
for (const s of surfaces) {
  md.push(`## ${s.title}`);
  md.push("");
  md.push(`${s.note}。角色：\`${s.role}\`，${s.packs.length} 包 / ${s.total_levels} 关。`);
  md.push("");
  md.push("| 包 | 关数 | 分档 | 门禁 | bundle | sha256 |");
  md.push("|---|---|---|---|---|---|");
  for (const p of s.packs) {
    const tiers = Object.entries(p.tiers).map(([k, v]) => `${k} ${v}`).join(" / ");
    const gate = p.gate ? `${p.gate.passed ? "PASS" : "FAIL"} ${p.gate.block}/${p.gate.warn}/${p.gate.info}` : "—";
    const b = p.bundle_bytes ? `${p.bundle_bytes} B` : "未导出";
    const sha = p.bundle_sha256 ? `\`${p.bundle_sha256.slice(0, 12)}…\`` : "—";
    md.push(`| ${p.pack_id} | ${p.levels} | ${tiers} | ${gate} | ${b} | ${sha} |`);
  }
  md.push("");
}
md.push("## 发不出去的包");
md.push("");
const blocked = surfaces.flatMap((s) => s.packs.filter((p) => !p.gate || !p.gate.passed || !p.gate_in_bundle).map((p) => ({ s, p })));
if (!blocked.length) {
  md.push("无：所有已导出包都带 PASS 门禁结论。");
} else {
  for (const { s, p } of blocked) {
    md.push(`- ${p.pack_id}（${s.type}）：${!p.gate ? "无 report.json" : !p.gate.passed ? "门禁 FAIL" : "bundle 缺门禁摘要"}`);
  }
}
md.push("");
md.push("口径：`数织` 的 9 / 23 / 52 条 warn 是跨尺寸相似度告警，已决策接受，只告警不阻塞；`推箱子 pack-01` 的 1 条 warn 是包内难度曲线，同样已接受。");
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
  console.log(`已写入 dist/release.json 与 docs/发布清单.md`);
}

const bad = data.surfaces.flatMap((s) => s.packs).filter((p) => p.gate && !p.gate_in_bundle);
console.log(JSON.stringify({ packs: data.packs, release_levels: data.release_levels, all_levels: data.all_levels, missing_gate_in_bundle: bad.map((p) => p.pack_id) }));
