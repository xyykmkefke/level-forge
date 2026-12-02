// 发布演练：从 pack-01 演化出 pack-02（保留 70 关 + 退役 30 关 + 新增 30 关），并重算门禁。
// 新增关卡取自临时池 levels/nonogram/pack-03 中「解哈希不在 pack-01」的候选（真正的新题，不是复制）。
// 用法：node tools/drill-release.mjs [--retire 30] [--add 30]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPack, readIndex } from '../src/core/manifest.mjs';
import { checkPack } from '../src/core/gate.mjs';
import { adapter as nonogram } from '../src/types/nonogram.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const getArg = (n, d) => {
  const i = args.indexOf('--' + n);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const retireCount = getArg('retire', 30);
const addCount = getArg('add', 30);

const v1Dir = path.join(ROOT, 'levels', 'nonogram', 'pack-01');
const poolDir = path.join(ROOT, 'drill', 'pool-nonogram');
const v2Dir = path.join(ROOT, 'levels', 'nonogram', 'pack-02');
if (!fs.existsSync(poolDir)) throw new Error('需要候选池 drill/pool-nonogram（生成器多产出的候选）');

const v1 = readPack(v1Dir);
const pool = readPack(poolDir);
const v1Answers = JSON.parse(fs.readFileSync(path.join(ROOT, 'answers', 'nonogram', 'pack-01.json'), 'utf8'));
const poolAnswers = JSON.parse(fs.readFileSync(path.join(ROOT, 'drill', 'pool-answers.json'), 'utf8'));

const v1Hashes = new Set(v1.puzzles.levels.map((l) => l.solution_hash));
const fresh = pool.puzzles.levels.filter((l) => !v1Hashes.has(l.solution_hash));
if (fresh.length < addCount) throw new Error(`新鲜关卡不足：${fresh.length} < ${addCount}`);
const poolManifest = new Map(pool.manifest.levels.map((m) => [m.level_id, m]));

const retiredIds = v1.puzzles.levels.slice(-retireCount).map((l) => l.level_id);
const carried = v1.puzzles.levels.filter((l) => !retiredIds.includes(l.level_id));
const newLevels = fresh.slice(0, addCount).map((lv, i) => ({ ...lv, level_id: `nonogram-p02-${101 + i}` }));
const poolIdByNew = new Map(newLevels.map((lv, i) => [lv.level_id, fresh[i].level_id]));

const levels = [...carried, ...newLevels].map((lv, i) => ({ ...lv, index: i }));
const v1ManifestById = new Map(v1.manifest.levels.map((m) => [m.level_id, m]));

const answers = {};
for (const lv of carried) answers[lv.level_id] = v1Answers[lv.level_id];
for (let i = 0; i < addCount; i++) answers[newLevels[i].level_id] = poolAnswers[fresh[i].level_id];

const manifestLevels = levels.map((lv, i) => {
  const src = v1ManifestById.get(lv.level_id) || poolManifest.get(poolIdByNew.get(lv.level_id));
  return {
    index: i,
    level_id: lv.level_id,
    size: { rows: lv.rows, cols: lv.cols },
    solution_hash: lv.solution_hash,
    difficulty_tier: lv.difficulty_tier,
    metrics: src ? src.metrics : {},
    retired: false,
  };
});

const tiers = {};
for (const m of manifestLevels) tiers[m.difficulty_tier] = (tiers[m.difficulty_tier] || 0) + 1;

const manifest = {
  pack_id: 'nonogram-pack-02',
  type: 'nonogram',
  level_count: manifestLevels.length,
  ruleset_hash: v1.manifest.ruleset_hash,
  solver_version: v1.manifest.solver_version,
  generator_version: 'level-forge/0.1.0',
  created_at: new Date().toISOString(),
  difficulty_curve: { tiers },
  levels: manifestLevels,
  retired: v1.manifest.levels
    .filter((m) => retiredIds.includes(m.level_id))
    .map((m) => ({ level_id: m.level_id, solution_hash: m.solution_hash, difficulty_tier: m.difficulty_tier, retired_at: new Date().toISOString(), reason: '发布演练：按版本节奏退役' })),
};

const puzzles = {
  pack_id: manifest.pack_id,
  type: 'nonogram',
  ruleset_hash: manifest.ruleset_hash,
  solver_version: manifest.solver_version,
  level_count: levels.length,
  shard: { index: 0, of: 1 },
  levels,
};

// 索引只用来查跨包重复；这里显式排除临时池，避免它污染全局索引
const globalIndex = {};
for (const lv of v1.puzzles.levels) globalIndex[lv.solution_hash] = { pack_id: v1.puzzles.pack_id, level_id: lv.level_id };
try {
  const sudoku = readPack(path.join(ROOT, 'levels', 'sudoku', 'pack-01'));
  for (const lv of sudoku.puzzles.levels) globalIndex[lv.solution_hash] = { pack_id: sudoku.puzzles.pack_id, level_id: lv.level_id };
} catch { /* 可选 */ }

const report = checkPack({ manifest, puzzlesJson: puzzles, answers, adapter: nonogram, globalIndex });

fs.mkdirSync(v2Dir, { recursive: true });
fs.writeFileSync(path.join(v2Dir, 'puzzles.json'), JSON.stringify(puzzles, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(v2Dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(v2Dir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

const curve = ['index,level_id,rows,cols,difficulty_tier,rounds,backtracks,first_step_ratio,clue_count'];
for (const [i, lv] of levels.entries()) {
  const m = manifestLevels[i].metrics || {};
  curve.push([i, lv.level_id, lv.rows, lv.cols, lv.difficulty_tier, m.rounds ?? 0, m.backtracks ?? 0, m.firstStepRatio ?? 0, m.clueCount ?? ''].join(','));
}
fs.writeFileSync(path.join(v2Dir, 'curve.csv'), curve.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(ROOT, 'answers', 'nonogram', 'pack-02.json'), JSON.stringify(answers, null, 2) + '\n', 'utf8');

// 全局解哈希索引：以 canonical 包重建（不含临时池），再叠加 v2 的新关
const index = {};
for (const [hash, owner] of Object.entries(readIndex(path.join(ROOT, 'index', 'solution-hashes.json')))) {
  if (owner.pack_id !== 'nonogram-pack-01' && owner.pack_id !== 'nonogram-pack-02' && owner.pack_id !== 'nonogram-pack-03') index[hash] = owner;
}
for (const lv of v1.puzzles.levels) index[lv.solution_hash] = { pack_id: v1.puzzles.pack_id, level_id: lv.level_id };
for (const lv of levels) index[lv.solution_hash] = { pack_id: manifest.pack_id, level_id: lv.level_id };
fs.writeFileSync(path.join(ROOT, 'index', 'solution-hashes.json'), JSON.stringify(index, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({ v2: v2Dir, active: levels.length, carried: carried.length, added: addCount, retired: retiredIds.length, gate: report.summary }, null, 2));
process.exit(report.summary.passed ? 0 : 1);
