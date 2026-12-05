#!/usr/bin/env node
// 把若干临时 staging 包合并进目标推箱子包：逐个重判（哈希/难度/指标），
// 与目标包、其它已发布包去重（同解 + 指纹相似度 0.8），再顺次重编号写盘。
//
// 为什么需要：单个生成进程 40 分钟只出个位数关，而机器有 32 核。
// 并行开几个 staging 包跑同样的门限，合并时统一去重，比单进程串行快得多。
//
// 用法：
//   node tools/merge-sokoban-staging.mjs --target 12 --from 90,91,92           # 预演，只报能并几关
//   node tools/merge-sokoban-staging.mjs --target 12 --from 90,91,92 --apply   # 真写
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPack } from '../src/core/manifest.mjs';
import { judge } from '../src/core/oracle.mjs';
import { adapter as sokoban, parseMap } from '../src/types/sokoban.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SOK = path.join(ROOT, 'levels', 'sokoban');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
const targetNo = String(arg('target', '')).padStart(2, '0');
const fromList = String(arg('from', '')).split(',').filter(Boolean).map((s) => s.padStart(2, '0'));
const apply = process.argv.includes('--apply');
if (!targetNo || !fromList.length) {
  console.error('用法：node tools/merge-sokoban-staging.mjs --target 12 --from 90,91,92 [--apply]');
  process.exit(2);
}

const targetDir = path.join(SOK, `pack-${targetNo}`);
const targetAnswersPath = path.join(ROOT, 'answers', 'sokoban', `pack-${targetNo}.json`);
if (!fs.existsSync(path.join(targetDir, 'manifest.json'))) {
  console.error(`目标包 pack-${targetNo} 不存在`);
  process.exit(2);
}

const readPack = (no) => {
  const dir = path.join(SOK, `pack-${no}`);
  const pz = JSON.parse(fs.readFileSync(path.join(dir, 'puzzles.json'), 'utf8'));
  const an = JSON.parse(fs.readFileSync(path.join(ROOT, 'answers', 'sokoban', `pack-${no}.json`), 'utf8'));
  return { pz, an };
};

function similarity(a, b) {
  if (a.length !== b.length) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

// 已有目标关（不重判，直接沿用 manifest 的结论）
const tgt = readPack(targetNo);
const levels = tgt.pz.levels.map((lv) => ({
  size: lv.size,
  puzzle: parseMap(lv.map),
  solution: { board: lv.map.slice(), plan: tgt.an[lv.level_id].plan },
  tier: lv.difficulty_tier,
  solutionHash: lv.solution_hash,
  metrics: JSON.parse(fs.readFileSync(path.join(targetDir, 'manifest.json'), 'utf8'))
    .levels.find((m) => m.level_id === lv.level_id).metrics,
}));

const seen = new Set(levels.map((l) => l.solutionHash));
const prints = levels.map((l) => ({ fp: sokoban.fingerprint(l.solution) }));

// 其它正式包的解哈希（staging 包不算）
for (const d of fs.readdirSync(SOK)) {
  if (!/^pack-\d+$/.test(d)) continue;
  const no = d.slice(5);
  if (no === targetNo || fromList.includes(no)) continue;
  const f = path.join(SOK, d, 'manifest.json');
  if (!fs.existsSync(f)) continue;
  for (const lv of JSON.parse(fs.readFileSync(f, 'utf8')).levels || []) if (lv.solution_hash) seen.add(lv.solution_hash);
}

const report = { target: `sokoban-pack-${targetNo}`, before: levels.length, sources: [] };
for (const no of fromList) {
  const stamp = { from: `sokoban-pack-${no}`, levels: 0, judged: 0, dup: 0, similar: 0, rejected: 0 };
  if (!fs.existsSync(path.join(SOK, `pack-${no}`, 'manifest.json'))) { stamp.error = 'not-found'; report.sources.push(stamp); continue; }
  const src = readPack(no);
  for (const lv of src.pz.levels) {
    stamp.levels++;
    const ans = src.an[lv.level_id];
    if (!ans || !ans.plan) { stamp.rejected++; continue; }
    const puzzle = parseMap(lv.map);
    const solution = { board: lv.map.slice(), plan: ans.plan };
    const j = judge(sokoban, { puzzle, solution });
    if (!j.ok) { stamp.rejected++; continue; }
    stamp.judged++;
    if (seen.has(j.solutionHash)) { stamp.dup++; continue; }
    const fp = sokoban.fingerprint(solution);
    if (prints.some((p) => similarity(p.fp, fp) >= 0.8)) { stamp.similar++; continue; }
    levels.push({ size: lv.size, puzzle: j.puzzle, solution, tier: j.tier, solutionHash: j.solutionHash, metrics: j.metrics });
    seen.add(j.solutionHash);
    prints.push({ fp });
  }
  report.sources.push(stamp);
}

// 上限：单 shard 最多 100 关。多出来的按来源顺序截断（先来先得），并记下截掉多少。
const limit = Number(arg('limit', '100'));
report.before = report.before;
report.afterMerge = levels.length;
if (levels.length > limit) {
  report.trimmed = levels.length - limit;
  levels.length = limit;
}

levels.forEach((lv, i) => { lv.level_id = `sokoban-p${targetNo}-${String(i + 1).padStart(3, '0')}`; });
report.after = levels.length;
report.added = levels.length - report.before;

if (apply) {
  const { puzzles, manifest } = buildPack({
    outDir: targetDir,
    packId: `sokoban-pack-${targetNo}`,
    type: 'sokoban',
    adapter: sokoban,
    levels,
    generatorVersion: 'level-forge/0.1.0',
  });
  const answers = {};
  for (const lv of levels) answers[lv.level_id] = lv.solution;
  fs.writeFileSync(targetAnswersPath, JSON.stringify(answers) + '\n', 'utf8');
  report.written = { puzzles: puzzles.level_count, manifest: manifest.level_count };
}

console.log(JSON.stringify(report, null, 2));
process.exit(0);

