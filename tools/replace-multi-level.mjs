#!/usr/bin/env node
// 替换多解包里的单关：按 level_id 定位，用同尺寸重新收一关（解数下限可调），保持顺序与编号。
// 用法：node tools/replace-multi-level.mjs --pack 02 --level nonogram-multi-p02-018 [--min-sols 3] [--sizes 12] [--seed-base 810000]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mulberry32 } from "../src/core/rng.mjs";
import { buildPack, readIndex, writeIndex } from "../src/core/manifest.mjs";
import { checkPack } from "../src/core/gate.mjs";
import { crossSizeSimilarity, sameShape, similarity } from "../src/core/similarity.mjs";
import { tierFor } from "../src/core/difficulty.mjs";
import { cluesFor, metrics, hashSolution, fingerprint } from "../src/types/nonogram.mjs";
import { FAMILY_IDS, samplePattern } from "../src/types/nonogram-patterns.mjs";
import { adapter, MAX_SOLUTIONS } from "../src/types/nonogram-multi.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes("--" + n) ? args[args.indexOf("--" + n) + 1] : d);
const PACK = String(opt("pack", ""));
const LEVEL = String(opt("level", ""));
const MIN_SOLS = Number(opt("min-sols", 3));
const SIZE = Number(opt("sizes", 0)) || null;
const SEED_BASE = Number(opt("seed-base", 810000));
const FAMILIES = String(opt("families", FAMILY_IDS.join(","))).split(",");
if (!PACK || !LEVEL) { console.error("需要 --pack 与 --level"); process.exit(2); }

const packDir = path.join(ROOT, "levels", "nonogram-multi", `pack-${PACK}`);
const answersPath = path.join(ROOT, "answers", "nonogram-multi", `pack-${PACK}.json`);
const indexPath = path.join(ROOT, "index", "solution-hashes.json");
const puzzles = JSON.parse(fs.readFileSync(path.join(packDir, "puzzles.json"), "utf8"));
const manifest = JSON.parse(fs.readFileSync(path.join(packDir, "manifest.json"), "utf8"));
const answers = JSON.parse(fs.readFileSync(answersPath, "utf8"));
const metricsById = Object.fromEntries(manifest.levels.map((lv) => [lv.level_id, lv.metrics]));

const levels = [];
let target = null;
for (const lv of puzzles.levels) {
  if (lv.level_id === LEVEL) {
    target = lv;
    continue;
  }
  levels.push({
    size: lv.size,
    puzzle: { ...adapter.unpackPuzzle(lv), meta: { pattern: lv.pattern, label: lv.pattern_label, solutionCount: lv.solution_count } },
    solution: answers[lv.level_id],
    metrics: metricsById[lv.level_id],
    tier: lv.difficulty_tier,
    solutionHash: lv.solution_hash,
    family: null,
    solutionCount: lv.solution_count,
    level_id: lv.level_id,
    existing: true,
  });
}
if (!target) { console.error("找不到关卡 " + LEVEL); process.exit(2); }
const rows = SIZE || target.size.rows, cols = SIZE || target.size.cols;
const spawned = [];

const globalPrints = [];
for (const dir of fs.readdirSync(path.join(ROOT, "levels", "nonogram-multi"))) {
  if (!/^pack-/.test(dir) || dir === `pack-${PACK}`) continue;
  const f = path.join(ROOT, "answers", "nonogram-multi", `${dir}.json`);
  if (!fs.existsSync(f)) continue;
  for (const s of Object.values(JSON.parse(fs.readFileSync(f, "utf8")))) globalPrints.push(fingerprint(s));
}
const localPrints = levels.map((lv) => fingerprint(lv.solution));
const stats = { seeds: 0, unique: 0, few: 0, many: 0, dup: 0, cross: 0 };
let seed = 0, replacement = null;
while (!replacement && seed < 300000) {
  const i = seed++;
  stats.seeds++;
  const family = FAMILIES[i % FAMILIES.length];
  const pattern = samplePattern(mulberry32(SEED_BASE + i), { rows, cols, family });
  if (!pattern) continue;
  const clues = cluesFor(pattern.cells, rows, cols);
  const puzzle = { rows, cols, rowClues: clues.rowClues, colClues: clues.colClues, meta: { pattern, label: pattern.label } };
  const res = adapter.countSolutions(puzzle, { limit: MAX_SOLUTIONS + 1, nodeCap: 200000 });
  if (!res.exhausted) continue;
  if (res.count < MIN_SOLS) { if (res.count <= 1) stats.unique++; else stats.few++; continue; }
  if (res.count > MAX_SOLUTIONS) { stats.many++; continue; }
  const solution = { rows, cols, cells: pattern.cells.slice() };
  const fp = fingerprint(solution);
  if (localPrints.some((p) => similarity(p, fp) >= 0.8) || globalPrints.some((p) => similarity(p, fp) >= 0.8)) { stats.dup++; continue; }
  if ([...localPrints, ...globalPrints].some((p) => !sameShape(p, fp) && crossSizeSimilarity(p, fp) >= 0.9)) { stats.cross++; continue; }
  const mm = metrics(puzzle, solution);
  mm.solutionCount = res.count;
  mm.boundedMulti = true;
  replacement = {
    size: { rows, cols },
    puzzle: { ...puzzle, meta: { ...puzzle.meta, solutionCount: res.count } },
    solution,
    metrics: mm,
    tier: tierFor(mm),
    solutionHash: hashSolution(solution),
    family,
    solutionCount: res.count,
    level_id: LEVEL,
    existing: false,
  };
}
if (!replacement) { console.error("没有收到合格替换关", stats); process.exit(1); }

// 按原位置插回
const out = [];
for (const lv of puzzles.levels) out.push(lv.level_id === LEVEL ? replacement : levels.find((x) => x.level_id === lv.level_id));

const packId = `nonogram-multi-pack-${PACK}`;
const globalIndex = readIndex(indexPath);
const { puzzles: nextPuzzles, manifest: nextManifest } = buildPack({
  outDir: packDir, packId, type: "nonogram-multi", adapter, levels: out,
  generatorVersion: "level-forge/0.1.0",
});
nextManifest.capabilities = adapter.capabilities;
nextManifest.multi = { maxSolutions: MAX_SOLUTIONS, check: "clue-satisfaction" };
nextPuzzles.capabilities = adapter.capabilities;

const nextAnswers = {};
for (const lv of out) nextAnswers[lv.level_id] = lv.solution;
fs.writeFileSync(answersPath, JSON.stringify(nextAnswers) + "\n", "utf8");

delete globalIndex[target.solution_hash];
const report = checkPack({ manifest: nextManifest, puzzlesJson: nextPuzzles, answers: nextAnswers, adapter, globalIndex });
fs.writeFileSync(path.join(packDir, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
for (const lv of out) globalIndex[lv.solutionHash] = { pack_id: packId, level_id: lv.level_id };
writeIndex(indexPath, globalIndex);

console.log(JSON.stringify({
  replaced: LEVEL,
  old: { solutions: metricsById[LEVEL].solutionCount, clues: metricsById[LEVEL].clueCount, hash: target.solution_hash },
  new: { solutions: replacement.solutionCount, clues: replacement.metrics.clueCount, tier: replacement.tier, size: rows + "x" + cols, hash: replacement.solutionHash },
  gate: report.summary,
  stats,
}, null, 2));
if (!report.summary.passed) process.exit(1);
