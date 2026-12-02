// 发布演练：从某个包演化出下一个版本包（携带 / 退役 / 新增），并重算门禁。
// 新增关卡取自候选池 drill/pool-nonogram 中「解哈希不在任何现有包」的候选（真正的新题，不是复制）。
// 用法：node tools/drill-release.mjs [--from 01] [--to 02] [--retire 30] [--add 30] [--start 101]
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
  return i >= 0 ? args[i + 1] : d;
};
const fromTag = String(getArg('from', '01'));
const toTag = String(getArg('to', '02'));
const retireCount = Number(getArg('retire', 30));
const addCount = Number(getArg('add', 30));
const idStart = Number(getArg('start', Number(toTag) * 100 + 1));

const fromDir = path.join(ROOT, 'levels', 'nonogram', `pack-${fromTag}`);
const toDir = path.join(ROOT, 'levels', 'nonogram', `pack-${toTag}`);
const poolDir = path.join(ROOT, 'drill', 'pool-nonogram');
if (!fs.existsSync(poolDir)) throw new Error('需要候选池 drill/pool-nonogram（生成器多产出的候选）');

const from = readPack(fromDir);
const pool = readPack(poolDir);
const fromAnswers = JSON.parse(fs.readFileSync(path.join(ROOT, 'answers', 'nonogram', `pack-${fromTag}.json`), 'utf8'));
const poolAnswers = JSON.parse(fs.readFileSync(path.join(ROOT, 'drill', 'pool-answers.json'), 'utf8'));

// 候选必须不在任何现有数织包里（含本次要覆盖的目标包）
const existingHashes = new Set();
for (const dir of fs.readdirSync(path.join(ROOT, 'levels', 'nonogram'))) {
  if (!/^pack-\d+$/.test(dir) || dir === `pack-${toTag}`) continue;
  for (const lv of readPack(path.join(ROOT, 'levels', 'nonogram', dir)).puzzles.levels) existingHashes.add(lv.solution_hash);
}
const fresh = pool.puzzles.levels.filter((l) => !existingHashes.has(l.solution_hash));
if (fresh.length < addCount) throw new Error(`新鲜关卡不足：${fresh.length} < ${addCount}`);
const poolManifest = new Map(pool.manifest.levels.map((m) => [m.level_id, m]));

const retiredIds = from.puzzles.levels.slice(-retireCount).map((l) => l.level_id);
const carried = from.puzzles.levels.filter((l) => !retiredIds.includes(l.level_id));

// 选新题时按解指纹贪心挑「与已有关卡最不像」的候选，避免新包重复主题
function similarity(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  if (la.length !== lb.length) return 0;
  let same = 0;
  let total = 0;
  for (let i = 0; i < la.length; i++) {
    if (la[i].length !== lb[i].length) return 0;
    for (let j = 0; j < la[i].length; j++) {
      total++;
      if (la[i][j] === lb[i][j]) same++;
    }
  }
  return total ? same / total : 0;
}
const carriedFps = carried.map((lv) => nonogram.fingerprint(fromAnswers[lv.level_id]));
const picked = [];
const used = new Set();
while (picked.length < addCount) {
  let best = null;
  let bestMax = Infinity;
  for (const cand of fresh) {
    if (used.has(cand.level_id)) continue;
    const fp = nonogram.fingerprint(poolAnswers[cand.level_id]);
    let max = 0;
    for (const cfp of carriedFps) {
      const s = similarity(fp, cfp);
      if (s > max) max = s;
      if (max >= bestMax) break;
    }
    for (const p of picked) {
      const s = similarity(fp, p.fp);
      if (s > max) max = s;
      if (max >= bestMax) break;
    }
    if (max < bestMax) {
      bestMax = max;
      best = { cand, fp };
    }
  }
  if (!best) throw new Error('无法再选出候选');
  used.add(best.cand.level_id);
  picked.push({ ...best, maxSim: bestMax });
}
const maxSims = picked.map((p) => p.maxSim);
const repeatPairs = maxSims.filter((s) => s >= 0.8).length;

const newLevels = picked.map((p, i) => ({ ...p.cand, level_id: `nonogram-p${toTag}-${idStart + i}` }));
const poolIdByNew = new Map(picked.map((p, i) => [`nonogram-p${toTag}-${idStart + i}`, p.cand.level_id]));

const levels = [...carried, ...newLevels].map((lv, i) => ({ ...lv, index: i }));
const fromManifestById = new Map(from.manifest.levels.map((m) => [m.level_id, m]));

const answers = {};
for (const lv of carried) answers[lv.level_id] = fromAnswers[lv.level_id];
for (const [newId, srcId] of poolIdByNew) answers[newId] = poolAnswers[srcId];

const manifestLevels = levels.map((lv, i) => {
  const src = fromManifestById.get(lv.level_id) || poolManifest.get(poolIdByNew.get(lv.level_id));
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

const retiredNow = from.manifest.levels
  .filter((m) => retiredIds.includes(m.level_id))
  .map((m) => ({ level_id: m.level_id, solution_hash: m.solution_hash, difficulty_tier: m.difficulty_tier, retired_at: new Date().toISOString(), reason: '发布演练：按版本节奏退役' }));

const manifest = {
  pack_id: `nonogram-pack-${toTag}`,
  type: 'nonogram',
  level_count: manifestLevels.length,
  ruleset_hash: from.manifest.ruleset_hash,
  solver_version: from.manifest.solver_version,
  generator_version: 'level-forge/0.1.0',
  created_at: new Date().toISOString(),
  difficulty_curve: { tiers },
  levels: manifestLevels,
  // 退役记录累积保留，便于跨版本追溯
  retired: [...(from.manifest.retired || []), ...retiredNow],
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

// 索引只用来查跨包重复；显式排除候选池与目标包自身
const globalIndex = {};
for (const dir of fs.readdirSync(path.join(ROOT, 'levels', 'nonogram'))) {
  if (!/^pack-\d+$/.test(dir) || dir === `pack-${toTag}`) continue;
  const p = readPack(path.join(ROOT, 'levels', 'nonogram', dir));
  for (const lv of p.puzzles.levels) globalIndex[lv.solution_hash] = { pack_id: p.puzzles.pack_id, level_id: lv.level_id };
}
try {
  const sudoku = readPack(path.join(ROOT, 'levels', 'sudoku', 'pack-01'));
  for (const lv of sudoku.puzzles.levels) globalIndex[lv.solution_hash] = { pack_id: sudoku.puzzles.pack_id, level_id: lv.level_id };
} catch { /* 可选 */ }

const report = checkPack({ manifest, puzzlesJson: puzzles, answers, adapter: nonogram, globalIndex });

fs.mkdirSync(toDir, { recursive: true });
fs.writeFileSync(path.join(toDir, 'puzzles.json'), JSON.stringify(puzzles, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(toDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
fs.writeFileSync(path.join(toDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

const curve = ['index,level_id,rows,cols,difficulty_tier,rounds,backtracks,first_step_ratio,clue_count'];
for (const [i, lv] of levels.entries()) {
  const m = manifestLevels[i].metrics || {};
  curve.push([i, lv.level_id, lv.rows, lv.cols, lv.difficulty_tier, m.rounds ?? 0, m.backtracks ?? 0, m.firstStepRatio ?? 0, m.clueCount ?? ''].join(','));
}
fs.writeFileSync(path.join(toDir, 'curve.csv'), curve.join('\n') + '\n', 'utf8');
fs.writeFileSync(path.join(ROOT, 'answers', 'nonogram', `pack-${toTag}.json`), JSON.stringify(answers, null, 2) + '\n', 'utf8');

// 全局解哈希索引：以现有数织包重建（不含候选池），再叠加本次结果
const index = {};
for (const [hash, owner] of Object.entries(readIndex(path.join(ROOT, 'index', 'solution-hashes.json')))) {
  if (owner.type !== 'nonogram' && !String(owner.pack_id).startsWith('nonogram-pack-')) index[hash] = owner;
}
for (const dir of fs.readdirSync(path.join(ROOT, 'levels', 'nonogram')).sort()) {
  if (!/^pack-\d+$/.test(dir)) continue;
  const p = readPack(path.join(ROOT, 'levels', 'nonogram', dir));
  for (const lv of p.puzzles.levels) index[lv.solution_hash] = { pack_id: p.puzzles.pack_id, level_id: lv.level_id };
}
fs.writeFileSync(path.join(ROOT, 'index', 'solution-hashes.json'), JSON.stringify(index, null, 2) + '\n', 'utf8');

console.log(JSON.stringify({ to: toDir, active: levels.length, carried: carried.length, added: addCount, retired: retiredIds.length, diversity: { maxSimMin: Math.min(...maxSims), maxSimMax: Math.max(...maxSims), repeatPairs }, gate: report.summary }, null, 2));
process.exit(report.summary.passed ? 0 : 1);
