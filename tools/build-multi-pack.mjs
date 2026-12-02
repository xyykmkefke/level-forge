// 多解数织语料：从设计族里收「解数 2..maxSolutions」的题面，走 B 口径（不做传播唯一，也不做无猜）。
// 用法：node tools/build-multi-pack.mjs [--count 20] [--pack 01] [--sizes 10]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { buildPack, readIndex, writeIndex } from '../src/core/manifest.mjs';
import { checkPack } from '../src/core/gate.mjs';
import { crossSizeSimilarity, sameShape, similarity } from '../src/core/similarity.mjs';
import { tierFor, difficultyScore } from '../src/core/difficulty.mjs';
import { cluesFor, metrics, hashSolution, fingerprint } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, samplePattern } from '../src/types/nonogram-patterns.mjs';
import { adapter, MAX_SOLUTIONS } from '../src/types/nonogram-multi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const COUNT = Number(opt('count', 20));
const PACK = String(opt('pack', '01'));
const SIZE = Number(opt('sizes', 10));
const SEED_BASE = Number(opt('seed-base', 700000));
const FAMILIES = String(opt('families', 'heart,house,arrow,glyph,ring,star5,hanzi-wang,hanzi-shan,hanzi-ri,hanzi-kou')).split(',');
const APPEND = args.includes('--append');

const picked = [];
const prints = [];
// 其他多解包已有的图案，用来挡住「换尺寸重发同一个图案」
const globalPrints = [];
const multiRoot = path.join(ROOT, 'levels', 'nonogram-multi');
if (fs.existsSync(multiRoot)) {
  for (const dir of fs.readdirSync(multiRoot)) {
    const ansFile = path.join(ROOT, 'answers', 'nonogram-multi', `${dir}.json`);
    if (!/^pack-/.test(dir) || !fs.existsSync(ansFile)) continue;
    const answers = JSON.parse(fs.readFileSync(ansFile, 'utf8'));
    for (const solution of Object.values(answers)) globalPrints.push(fingerprint(solution));
  }
}
const existingIds = new Set();
let existingCount = 0;
if (APPEND) {
  const packDir = path.join(ROOT, 'levels', 'nonogram-multi', `pack-${PACK}`);
  const puzzles = JSON.parse(fs.readFileSync(path.join(packDir, 'puzzles.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(packDir, 'manifest.json'), 'utf8'));
  const answers = JSON.parse(fs.readFileSync(path.join(ROOT, 'answers', 'nonogram-multi', `pack-${PACK}.json`), 'utf8'));
  const metricsById = Object.fromEntries(manifest.levels.map((lv) => [lv.level_id, lv.metrics]));
  for (const lv of puzzles.levels) {
    const solution = answers[lv.level_id];
    if (!solution) throw new Error('append 缺少答案：' + lv.level_id);
    picked.push({
      size: lv.size,
      puzzle: { ...adapter.unpackPuzzle(lv), meta: { pattern: lv.pattern, label: lv.pattern_label, solutionCount: lv.solution_count } },
      solution,
      metrics: metricsById[lv.level_id],
      tier: lv.difficulty_tier,
      solutionHash: lv.solution_hash,
      family: null,
      solutionCount: lv.solution_count,
      level_id: lv.level_id,
      existing: true,
    });
    prints.push(fingerprint(solution));
    existingIds.add(lv.level_id);
  }
  existingCount = picked.length;
  console.log(`append：已有 ${existingCount} 关，目标 ${COUNT}`);
}
const stats = { seeds: 0, rejectedContradiction: 0, rejectedUnique: 0, rejectedTooMany: 0, rejectedDuplicate: 0, rejectedCrossSize: 0, byFamily: {}, byCounts: {} };
let seed = 0;
while (picked.length < COUNT && seed < 300000) {
  const i = seed++;
  stats.seeds++;
  const family = FAMILIES[i % FAMILIES.length];
  const pattern = samplePattern(mulberry32(SEED_BASE + i), { rows: SIZE, cols: SIZE, family });
  if (!pattern) continue;
  const clues = cluesFor(pattern.cells, SIZE, SIZE);
  const puzzle = { rows: SIZE, cols: SIZE, rowClues: clues.rowClues, colClues: clues.colClues, meta: { pattern, label: pattern.label } };
  const res = adapter.countSolutions(puzzle, { limit: MAX_SOLUTIONS + 1, nodeCap: 200000 });
  if (!res.exhausted) continue;
  if (res.count === 0) { stats.rejectedContradiction++; continue; }
  if (res.count < 2) { stats.rejectedUnique++; continue; }
  if (res.count > MAX_SOLUTIONS) { stats.rejectedTooMany++; continue; }
  const solution = { rows: SIZE, cols: SIZE, cells: pattern.cells.slice() };
  const fp = fingerprint(solution);
  if (prints.some((p) => similarity(p, fp) >= 0.8) || globalPrints.some((p) => similarity(p, fp) >= 0.8)) { stats.rejectedDuplicate++; continue; }
  if ([...prints, ...globalPrints].some((p) => !sameShape(p, fp) && crossSizeSimilarity(p, fp) >= 0.9)) { stats.rejectedCrossSize++; continue; }
  prints.push(fp);
  const solutionHash = hashSolution(solution);
  const mm = metrics(puzzle, solution);
  mm.solutionCount = res.count;
  mm.boundedMulti = true;
  picked.push({
    size: { rows: SIZE, cols: SIZE },
    puzzle: { ...puzzle, meta: { ...puzzle.meta, solutionCount: res.count } },
    solution,
    metrics: mm,
    tier: tierFor(mm),
    solutionHash,
    family,
    solutionCount: res.count,
  });
  stats.byFamily[family] = (stats.byFamily[family] || 0) + 1;
  stats.byCounts[res.count] = (stats.byCounts[res.count] || 0) + 1;
}

if (!picked.length) throw new Error('没有收到任何多解题面');

const fresh = picked.filter((lv) => !lv.existing);
const sorted = fresh
  .slice()
  .sort((a, b) => difficultyScore(a.metrics) - difficultyScore(b.metrics) || a.solutionHash.localeCompare(b.solutionHash));
let seq = existingCount + 1;
const levels = picked.filter((lv) => lv.existing).slice();
for (const lv of sorted) levels.push({ ...lv, level_id: `nonogram-multi-p${PACK}-${String(seq++).padStart(3, '0')}` });

const packId = `nonogram-multi-pack-${PACK}`;
const outDir = path.join(ROOT, 'levels', 'nonogram-multi', `pack-${PACK}`);
const answersDir = path.join(ROOT, 'answers', 'nonogram-multi');
const indexPath = path.join(ROOT, 'index', 'solution-hashes.json');
const globalIndex = readIndex(indexPath);

const { puzzles, manifest } = buildPack({
  outDir,
  packId,
  type: 'nonogram-multi',
  adapter,
  levels,
  generatorVersion: 'level-forge/0.1.0',
});

manifest.capabilities = adapter.capabilities;
manifest.multi = { maxSolutions: MAX_SOLUTIONS, check: 'clue-satisfaction' };
puzzles.capabilities = adapter.capabilities;

const answers = {};
for (const lv of levels) answers[lv.level_id] = lv.solution;
fs.mkdirSync(answersDir, { recursive: true });
fs.writeFileSync(path.join(answersDir, `pack-${PACK}.json`), JSON.stringify(answers) + '\n', 'utf8');

const report = checkPack({ manifest, puzzlesJson: puzzles, answers, adapter, globalIndex });
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

for (const lv of levels) globalIndex[lv.solutionHash] = { pack_id: packId, level_id: lv.level_id };
writeIndex(indexPath, globalIndex);

const tierCounts = {};
for (const lv of levels) tierCounts[lv.tier] = (tierCounts[lv.tier] || 0) + 1;
console.log(JSON.stringify({
  pack_id: packId,
  levels: levels.length,
  added: levels.length - existingCount,
  tiers: tierCounts,
  solutionCounts: stats.byCounts,
  families: stats.byFamily,
  gate: report.summary,
  stats: { seeds: stats.seeds, rejectedUnique: stats.rejectedUnique, rejectedTooMany: stats.rejectedTooMany, rejectedDuplicate: stats.rejectedDuplicate, rejectedCrossSize: stats.rejectedCrossSize, rejectedContradiction: stats.rejectedContradiction },
  outDir: path.relative(ROOT, outDir),
}, null, 2));
if (!report.summary.passed) process.exit(1);
