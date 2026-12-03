// 生成基准语料包：候选生成 → 四步判定 → 去重 → 排序 → 写包 → 跑门禁。
// 用法：node tools/build-corpus.mjs nonogram --count 100 --pack 01
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPack, makeLevelId, readIndex, writeIndex } from '../src/core/manifest.mjs';
import { judge } from '../src/core/oracle.mjs';
import { checkPack } from '../src/core/gate.mjs';
import { crossSizeSimilarity, sameShape } from '../src/core/similarity.mjs';
import { difficultyScore } from '../src/core/difficulty.mjs';
import { adapter as nonogram, fromPattern } from '../src/types/nonogram.mjs';
import { FAMILY_IDS as NONOGRAM_FAMILIES, samplePattern } from '../src/types/nonogram-patterns.mjs';
import { mulberry32 } from '../src/core/rng.mjs';
import { adapter as sudoku } from '../src/types/sudoku.mjs';
import { adapter as sokoban, solve as sokobanSolve } from '../src/types/sokoban.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const out = { type: argv[0], count: 100, pack: '01', sizes: [15], seedBase: 100000, minPushes: null, sizeBudgetSec: 420 };
  for (let i = 1; i < argv.length; i++) {
    const k = argv[i];
    const v = argv[i + 1];
    if (k === '--count') out.count = Number(v);
    if (k === '--pack') out.pack = v;
    if (k === '--sizes') out.sizes = v.split(',').map(Number);
    if (k === '--family') out.family = v;
    if (k === '--seed-base') out.seedBase = Number(v);
    if (k === '--min-pushes') out.minPushes = Number(v);
    if (k === '--size-budget') out.sizeBudgetSec = Number(v);
  }
  return out;
}

function similarity(a, b) {
  if (a.length !== b.length) return 0;
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

function buildNonogram({ count, pack, sizes, family: pinnedFamily, seedBase = 100000 }) {
  const candidates = [];
  const prints = [];
  const stats = { patterns: 0, unsolvable: 0, duplicates: 0, crossDuplicates: 0, byFamily: {}, bySize: {}, removedClues: 0 };
  let seed = 0;
  const maxSeeds = 30000;
  while (candidates.length < count && seed < maxSeeds) {
    const i = seed++;
    // 未指定族时 85% 走块状马赛克（当前唯一高产的纯行传播图案族），15% 试其他族；指定族时只采该族
    const family = pinnedFamily || (i % 20 < 17 ? 'mosaic' : NONOGRAM_FAMILIES[(i + 1) % NONOGRAM_FAMILIES.length]);
    const rows = sizes[i % sizes.length];
    const pattern = samplePattern(mulberry32(seedBase + i), { rows, cols: rows, family });
    if (!pattern) continue;
    stats.patterns++;
    if (pattern.fillRatio < 0.12 || pattern.fillRatio > 0.8) continue;
    const g = fromPattern(pattern, { rows, cols: rows });
    if (!g) {
      stats.unsolvable++;
      continue;
    }
    const j = judge(nonogram, { puzzle: g.puzzle, solution: g.solution, minimize: false });
    if (!j.ok) {
      stats.unsolvable++;
      continue;
    }
    const fp = nonogram.fingerprint(g.solution);
    if (prints.some((p) => similarity(p.fp, fp) >= 0.8)) {
      stats.duplicates++;
      continue;
    }
    // 跨尺寸去重：同一图案换尺寸重发（15×15 与 10×10）也要拒收
    if (prints.some((p) => !sameShape(p.fp, fp) && crossSizeSimilarity(p.fp, fp) >= 0.9)) {
      stats.crossDuplicates++;
      continue;
    }
    prints.push({ fp });
    candidates.push({
      size: { rows, cols: rows },
      puzzle: j.puzzle,
      solution: g.solution,
      metrics: j.metrics,
      tier: j.tier,
      solutionHash: j.solutionHash,
      family: g.pattern.family,
    });
    stats.byFamily[g.pattern.family] = (stats.byFamily[g.pattern.family] || 0) + 1;
    stats.bySize[`${rows}x${rows}`] = (stats.bySize[`${rows}x${rows}`] || 0) + 1;
    stats.removedClues += g.removedClues;
  }
  return { candidates, stats, seedsUsed: seed };
}

const TYPE_MAP = {
  nonogram: { adapter: nonogram, build: buildNonogram },
  sokoban: {
    adapter: sokoban,
    build: ({ count, sizes, pack, seedBase, minPushes: minPushesOverride, sizeBudgetSec }) => {
      const candidates = [];
      const prints = [];
      const hashes = new Set();
      const stats = { generated: 0, rejected: 0, duplicates: 0, bySize: {}, byPushes: {}, tries: 0 };
      const quotaPerSize = Math.ceil(count / sizes.length);
      for (const rows of sizes) {
        let made = 0;
        let tries = 0;
        const maxTries = quotaPerSize * 30;
        const sizeStart = Date.now();
        // 12×12 四箱单次 generate 可能跑满两分钟，必须给每个尺寸一个时间上限，否则会挂死
        const sizeBudgetMs = (sizeBudgetSec ?? 420) * 1000;
        while (made < quotaPerSize && tries < maxTries && Date.now() - sizeStart < sizeBudgetMs) {
          tries++;
          stats.tries++;
          const boxes = rows >= 12 ? 4 : rows >= 11 ? 3 : 2;
          const g = sokoban.generate({
            // 同尺寸换不同种子前缀，避免和上一尺寸复用同一条随机流
            seed: `sokoban-${pack}-${seedBase}-${rows}-${made}-${tries}`,
            rows,
            cols: rows,
            boxes,
            pulls: 100,
            attempts: 60,
            wallDensity: rows >= 11 ? 0.14 : 0.2,
            // 参数扫描结论：双隔墙模板接受率 6/6、推数 12–27；单隔墙与墙块模板几乎不出关
            template: rows >= 11 ? 'double' : 'room',
            strategy: 'beam',
            // 11×11 抬到 15 推，直接把产出的重心压到 D3（9–14 是 D2，15–24 才是 D3）
            minPushes: minPushesOverride ?? (rows >= 11 ? 15 : 10),
            maxPushes: 60,
          });
          if (!g) continue;
          stats.generated++;
          const j = judge(sokoban, { puzzle: g.puzzle, solution: g.solution });
          if (!j.ok) {
            stats.rejected++;
            continue;
          }
          const fp = sokoban.fingerprint(g.solution);
          // 指纹现在是「盘面规模+箱数+推箱方向序列」，看的是玩法重复而不是墙形
          // 0.8 与门禁 warn 阈值对齐：0.85 会放过 0.80–0.84 的近似关，扩量时会出现连续同型
          if (prints.some((p) => similarity(p.fp, fp) >= 0.8) || hashes.has(j.solutionHash)) {
            stats.duplicates++;
            continue;
          }
          prints.push({ fp });
          hashes.add(j.solutionHash);
          candidates.push({
            size: { rows, cols: rows },
            puzzle: j.puzzle,
            solution: g.solution,
            metrics: j.metrics,
            tier: j.tier,
            solutionHash: j.solutionHash,
          });
          made++;
          const key = `${rows}x${rows}`;
          stats.bySize[key] = (stats.bySize[key] || 0) + 1;
          stats.byPushes[j.metrics.pushes] = (stats.byPushes[j.metrics.pushes] || 0) + 1;
        }
      }
      return { candidates, stats, seedsUsed: stats.tries };
    },
  },
  sudoku: {
    adapter: sudoku,
    build: ({ count, sizes }) => {
      const candidates = [];
      const prints = [];
      const stats = { tried: 0, duplicates: 0, byFamily: {} };
      let seed = 0;
      while (candidates.length < count && seed < 2000) {
        const g = sudoku.generate({ seed, targetClues: 24 });
        seed++;
        stats.tried++;
        const j = judge(sudoku, { puzzle: g.puzzle, solution: g.solution });
        if (!j.ok) continue;
        const fp = sudoku.fingerprint(g.solution);
        if (prints.some((p) => similarity(p.fp, fp) >= 0.9)) {
          stats.duplicates++;
          continue;
        }
        prints.push({ fp });
        candidates.push({
          size: { rows: 9, cols: 9 },
          puzzle: j.puzzle,
          solution: g.solution,
          metrics: j.metrics,
          tier: j.tier,
          solutionHash: j.solutionHash,
        });
        stats.byFamily.d = (stats.byFamily.d || 0) + 1;
      }
      return { candidates, stats, seedsUsed: seed };
    },
  },
};

function main() {
  const args = parseArgs(process.argv.slice(2));
  const entry = TYPE_MAP[args.type];
  if (!entry) {
    console.error(`未知类型：${args.type}（可用：${Object.keys(TYPE_MAP).join(' / ')}）`);
    process.exit(2);
  }
  const adapter = entry.adapter;
  const { candidates, stats, seedsUsed } = entry.build(args);
  if (!candidates.length) {
    console.error('零候选，未写包');
    process.exit(1);
  }

  const sorted = candidates
    .slice()
    .sort((a, b) => difficultyScore(a.metrics) - difficultyScore(b.metrics) || a.solutionHash.localeCompare(b.solutionHash));
  const levels = sorted.map((lv, i) => ({ ...lv, level_id: makeLevelId(args.type, Number(args.pack), i + 1) }));

  const packId = `${args.type}-pack-${args.pack}`;
  const outDir = path.join(ROOT, 'levels', args.type, `pack-${args.pack}`);
  const answersDir = path.join(ROOT, 'answers', args.type);
  const indexPath = path.join(ROOT, 'index', 'solution-hashes.json');
  const globalIndex = readIndex(indexPath);

  const { puzzles, manifest } = buildPack({
    outDir,
    packId,
    type: args.type,
    adapter,
    levels,
    generatorVersion: 'level-forge/0.1.0',
  });

  const answers = {};
  for (const lv of levels) answers[lv.level_id] = lv.solution;
  fs.mkdirSync(answersDir, { recursive: true });
  fs.writeFileSync(path.join(answersDir, `pack-${args.pack}.json`), JSON.stringify(answers) + '\n', 'utf8');

  const report = checkPack({ manifest, puzzlesJson: puzzles, answers, adapter, globalIndex });
  fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');

  for (const lv of levels) {
    globalIndex[lv.solutionHash] = { pack_id: packId, level_id: lv.level_id };
  }
  writeIndex(indexPath, globalIndex);

  const tierCounts = {};
  for (const lv of levels) tierCounts[lv.tier] = (tierCounts[lv.tier] || 0) + 1;
  console.log(
    JSON.stringify(
      {
        type: args.type,
        pack_id: packId,
        levels: levels.length,
        requested: args.count,
        tiers: tierCounts,
        gate: report.summary,
        buildStats: stats,
        seedsUsed,
        outDir: path.relative(ROOT, outDir),
      },
      null,
      2
    )
  );
  if (!report.summary.passed) process.exit(1);
}

main();
