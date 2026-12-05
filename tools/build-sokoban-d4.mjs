// 推箱子高推力可续跑生成器：每接受一关就落盘，进程被断也不会丢掉已收的关。
// 用法：node tools/build-sokoban-d4.mjs [--pack 03] [--target 24] [--min 25] [--gen-min 25] [--max-tries 800] [--budget 3000]
//       --gen-min 可低于 --min：用低门槛种子段生成候选，只接受推数 ≥ --min 的关（用于 D5 扩量）。
//       --seed-prefix 可复用探测阶段的高产种子段，如 d4-11-34，种子为 <prefix>-<offset+tries>。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPack, makeLevelId } from '../src/core/manifest.mjs';
import { judge } from '../src/core/oracle.mjs';
import { adapter as sokoban, generate, parseMap } from '../src/types/sokoban.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const packNo = String(arg('pack', '03')).padStart(2, '0');
const target = Number(arg('target', 24));
const minPushes = Number(arg('min', 25));
const genMinPushes = Number(arg('gen-min', minPushes));
// 上限：深区专包要卡 <=40，否则 min=34 直采会混进 41+ 的 D5
const maxAccepts = Number(arg('max', 60));
const maxTries = Number(arg('max-tries', 800));
const budgetMs = Number(arg('budget', 3000)) * 1000;
const seedBase = Number(arg('seed-base', 400000));
const seedOffset = Number(arg('seed-offset', Date.now()));
const seedPrefix = arg('seed-prefix', '');
const rows = 11;
const cols = 11;
const boxes = 3;

const outDir = path.join(ROOT, 'levels', 'sokoban', `pack-${packNo}`);
const answersPath = path.join(ROOT, 'answers', 'sokoban', `pack-${packNo}.json`);
const packId = `sokoban-pack-${packNo}`;

let levels = [];
let nextIndex = 1;
if (fs.existsSync(path.join(outDir, 'puzzles.json')) && fs.existsSync(answersPath)) {
  const puzzles = JSON.parse(fs.readFileSync(path.join(outDir, 'puzzles.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8'));
  const answers = JSON.parse(fs.readFileSync(answersPath, 'utf8'));
  const metricsById = Object.fromEntries(manifest.levels.map((lv) => [lv.level_id, lv]));
  levels = puzzles.levels.map((lv) => ({
    level_id: lv.level_id,
    size: lv.size,
    puzzle: parseMap(lv.map),
    solution: answers[lv.level_id],
    metrics: metricsById[lv.level_id].metrics,
    tier: lv.difficulty_tier,
    solutionHash: lv.solution_hash,
  }));
  nextIndex = levels.length + 1;
  console.log(`resume：已有 ${levels.length} 关，目标 ${target}`);
} else {
  console.log(`新建：目标 ${target}`);
}

const prints = levels.map((lv) => ({ fp: sokoban.fingerprint(lv.solution) }));
const hashes = new Set(levels.map((lv) => lv.solutionHash));

// 跨包去重：早前这里只做包内去重，pack-12 第 4 关直接和 pack-07 第 32 关撞成同一解
// （solution_hash 与 metrics 全等），是集级门禁抓出来的。把其它包的已发布解哈希一并并进来。
const globalHashes = new Set(hashes);
const sokDir = path.join(ROOT, 'levels', 'sokoban');
for (const d of fs.readdirSync(sokDir)) {
  if (!/^pack-\d+$/.test(d) || d === `pack-${packNo}`) continue;
  const f = path.join(sokDir, d, 'manifest.json');
  if (!fs.existsSync(f)) continue;
  for (const lv of JSON.parse(fs.readFileSync(f, 'utf8')).levels || []) {
    if (lv.solution_hash) globalHashes.add(lv.solution_hash);
  }
}
console.log(`跨包去重：并入 ${globalHashes.size - hashes.size} 条他包解哈希`);

// 参照包去重：staging 并行产关时看不到目标包已有的盘，合并阶段会有一半被相似度挡掉。
// --ref 12,11 直接把参照包的指纹与解哈希并进判据，边生成边避开，省掉合并时的浪费。
const refList = String(arg('ref', '')).split(',').filter(Boolean).map((s) => s.padStart(2, '0'));
let refPrints = 0;
for (const no of refList) {
  const dir = path.join(sokDir, `pack-${no}`);
  const mfPath = path.join(dir, 'manifest.json');
  const anPath = path.join(ROOT, 'answers', 'sokoban', `pack-${no}.json`);
  if (!fs.existsSync(mfPath) || !fs.existsSync(anPath)) continue;
  const mf = JSON.parse(fs.readFileSync(mfPath, 'utf8'));
  const an = JSON.parse(fs.readFileSync(anPath, 'utf8'));
  const pz = JSON.parse(fs.readFileSync(path.join(dir, 'puzzles.json'), 'utf8'));
  for (const lv of mf.levels || []) {
    if (lv.solution_hash) globalHashes.add(lv.solution_hash);
    const map = pz.levels.find((x) => x.level_id === lv.level_id)?.map;
    const ans = an[lv.level_id];
    if (map && ans?.plan) {
      prints.push({ fp: sokoban.fingerprint({ board: map, plan: ans.plan }) });
      refPrints++;
    }
  }
}
if (refList.length) console.log(`参照包 ${refList.join('/')}：并入 ${refPrints} 条指纹用于避开`);

function similarity(a, b) {
  if (a.length !== b.length) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

function write() {
  const { puzzles, manifest } = buildPack({
    outDir,
    packId,
    type: 'sokoban',
    adapter: sokoban,
    levels,
    generatorVersion: 'level-forge/0.1.0',
  });
  const answers = {};
  for (const lv of levels) answers[lv.level_id] = lv.solution;
  fs.mkdirSync(path.dirname(answersPath), { recursive: true });
  fs.writeFileSync(answersPath, JSON.stringify(answers) + '\n', 'utf8');
  console.log(`checkpoint：${levels.length} 关已落盘（${puzzles.level_count}）`);
}

const started = Date.now();
let tries = 0;
while (levels.length < target && tries < maxTries && Date.now() - started < budgetMs) {
  tries++;
  const seed = seedPrefix
    ? `${seedPrefix}-${seedOffset + tries}`
    : `d4-resume-${packNo}-${seedBase}-${seedOffset}-${tries}`;
  const g = generate({
    seed,
    rows,
    cols,
    boxes,
    pulls: 100,
    attempts: 60,
    wallDensity: 0.14,
    template: 'double',
    strategy: 'beam',
    minPushes: genMinPushes,
    maxPushes: Math.max(maxAccepts, genMinPushes),
  });
  if (!g) continue;
  if (g.metrics.pushes < minPushes) continue;
  if (g.metrics.pushes > maxAccepts) continue;
  const j = judge(sokoban, { puzzle: g.puzzle, solution: g.solution });
  if (!j.ok) {
    // 绝大多数 D4 候选死在这里：最短解动作序列不唯一
    continue;
  }
  const fp = sokoban.fingerprint(g.solution);
  if (globalHashes.has(j.solutionHash) || prints.some((p) => similarity(p.fp, fp) >= 0.8)) continue;
  const lv = {
    level_id: makeLevelId('sokoban', Number(packNo), nextIndex),
    size: { rows, cols },
    puzzle: j.puzzle,
    solution: g.solution,
    metrics: j.metrics,
    tier: j.tier,
    solutionHash: j.solutionHash,
  };
  levels.push(lv);
  prints.push({ fp });
  hashes.add(j.solutionHash);
  globalHashes.add(j.solutionHash);
  nextIndex++;
  console.log(`accepted ${lv.level_id} pushes=${j.metrics.pushes}（${levels.length}/${target}）`);
  write();
}

const byPushes = {};
for (const lv of levels) byPushes[lv.metrics.pushes] = (byPushes[lv.metrics.pushes] || 0) + 1;
console.log(JSON.stringify({
  pack: packId,
  levels: levels.length,
  target,
  minPushes,
  genMinPushes,
  maxAccepts,
  seedPrefix: seedPrefix || null,
  tries,
  seedOffset,
  byPushes,
  ms: Date.now() - started,
}, null, 2));

