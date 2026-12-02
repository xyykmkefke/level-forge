// forge CLI：check（集级门禁）/ verify（复算）/ build（转调语料生成）。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readPack, readIndex } from '../src/core/manifest.mjs';
import { checkPack } from '../src/core/gate.mjs';
import { tierFor } from '../src/core/difficulty.mjs';
import { adapter as nonogram } from '../src/types/nonogram.mjs';
import { adapter as nonogramMulti } from '../src/types/nonogram-multi.mjs';
import { adapter as sudoku } from '../src/types/sudoku.mjs';
import { adapter as sokoban } from '../src/types/sokoban.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTERS = { nonogram, 'nonogram-multi': nonogramMulti, sudoku, sokoban };

function packNumber(packId) {
  return String(packId).split('-').pop();
}

function loadAnswers(pack) {
  const file = path.join(ROOT, 'answers', pack.type, `pack-${packNumber(pack.pack_id)}.json`);
  if (!fs.existsSync(file)) return {};
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function cmdCheck(argv) {
  const packDir = path.resolve(ROOT, argv[0] || '');
  const pack = readPack(packDir);
  const adapter = ADAPTERS[pack.puzzles.type];
  if (!adapter) throw new Error(`未知类型 ${pack.puzzles.type}`);
  const answers = loadAnswers(pack.puzzles);
  const globalIndex = readIndex(path.join(ROOT, 'index', 'solution-hashes.json'));
  const report = checkPack({ manifest: pack.manifest, puzzlesJson: pack.puzzles, answers, adapter, globalIndex });
  if (argv.includes('--write')) {
    fs.writeFileSync(path.join(packDir, 'report.json'), JSON.stringify(report, null, 2) + '\n', 'utf8');
  }
  if (argv.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    console.log(`forge check ${pack.manifest.pack_id}（${pack.manifest.type}，${pack.manifest.level_count} 关）`);
    for (const c of report.checks) if (c.severity !== 'info') console.log(`  [${c.severity}] ${c.id}: ${c.message}`);
    console.log(`  结果：block=${report.summary.block} warn=${report.summary.warn} info=${report.summary.info} → ${report.summary.passed ? 'PASS' : 'FAIL'}`);
  }
  return report.summary.passed ? 0 : 1;
}

function cmdVerify(argv) {
  const packDir = path.resolve(ROOT, argv[0] || '');
  const pack = readPack(packDir);
  const adapter = ADAPTERS[pack.puzzles.type];
  const answers = loadAnswers(pack.puzzles);
  const problems = [];
  const rejectedByBudget = [];
  const levels = pack.puzzles.levels;
  // 门禁与 verify 用固定预算（候选生成阶段才允许放大预算）；超预算单独记，不算「证明失败」
  const maxMsArg = argv.indexOf('--max-ms');
  const VERIFY_BUDGET = { maxMs: maxMsArg >= 0 ? Number(argv[maxMsArg + 1]) || 2000 : 2000 };
  if (pack.manifest.ruleset_hash !== adapter.rulesetHash) {
    problems.push({ level_id: null, issue: 'ruleset_hash 与当前求解器不一致（判据变了）' });
  }
  if (pack.manifest.solver_version !== adapter.solverVersion) {
    problems.push({ level_id: null, issue: `solver_version 不一致：包内 ${pack.manifest.solver_version}，当前 ${adapter.solverVersion}` });
  }
  for (const lv of levels) {
    const puzzle = adapter.unpackPuzzle(lv);
    const m = pack.manifest.levels.find((x) => x.level_id === lv.level_id);
    if (adapter.capabilities?.uniqueness === 'bounded-multi') {
      const ans = answers[lv.level_id];
      if (!ans) { problems.push({ level_id: lv.level_id, issue: '多解包缺答案，无法复算' }); continue; }
      const self = adapter.propagate(puzzle, { cells: adapter.initialCells(ans) });
      if (!self.solved || self.contradiction) { problems.push({ level_id: lv.level_id, issue: '答案本身不满足线索' }); continue; }
      const hash = adapter.hashSolution(self.solution);
      if (hash !== lv.solution_hash) problems.push({ level_id: lv.level_id, issue: `solution_hash 复算不一致（${hash} ≠ ${lv.solution_hash}）` });
      const cnt = adapter.countSolutions(puzzle, { limit: adapter.capabilities.maxSolutions + 1, nodeCap: 200000 });
      if (!cnt.exhausted || cnt.count < 2 || cnt.count > adapter.capabilities.maxSolutions) {
        problems.push({ level_id: lv.level_id, issue: `解数复算越界（${cnt.count}，上限 ${adapter.capabilities.maxSolutions}）` });
      } else if (m) {
        const metrics = adapter.metrics(puzzle, ans);
        const tier = metrics.tier ?? tierFor(metrics);
        if (tier !== m.difficulty_tier) problems.push({ level_id: lv.level_id, issue: `难度档复算漂移：${m.difficulty_tier} → ${tier}` });
      }
      continue;
    }
    const res = adapter.propagate(puzzle, VERIFY_BUDGET);
    if (res.timedOut) {
      rejectedByBudget.push({ level_id: lv.level_id, issue: `求解超出 ${VERIFY_BUDGET.maxMs} ms 预算（rejected_by_budget）` });
      continue;
    }
    if (!res.solved || res.contradiction) {
      problems.push({ level_id: lv.level_id, issue: '传播无法解出（不再是唯一/无猜）' });
      continue;
    }
    const hash = adapter.hashSolution(res.solution);
    if (hash !== lv.solution_hash) {
      problems.push({ level_id: lv.level_id, issue: `solution_hash 复算不一致（${hash} ≠ ${lv.solution_hash}）` });
    }
    if (m) {
      const metrics = adapter.metrics(puzzle, res.solution);
      const tier = metrics.tier ?? tierFor(metrics);
      if (tier !== m.difficulty_tier) {
        problems.push({ level_id: lv.level_id, issue: `难度档复算漂移：${m.difficulty_tier} → ${tier}` });
      }
      if (metrics.rounds !== m.metrics.rounds) {
        problems.push({ level_id: lv.level_id, issue: `传播轮数漂移：${m.metrics.rounds} → ${metrics.rounds}` });
      }
    }
  }
  console.log(
    JSON.stringify(
      {
        pack_id: pack.manifest.pack_id,
        levels: levels.length,
        problems: problems.length,
        rejected_by_budget: rejectedByBudget.length,
        budget_ms: VERIFY_BUDGET.maxMs,
        details: problems,
        budget_details: rejectedByBudget,
      },
      null,
      2,
    ),
  );
  return problems.length ? 1 : 0;
}

function cmdBuild(argv) {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-corpus.mjs'), ...argv], { stdio: 'inherit' });
  return res.status ?? 1;
}

function usage() {
  console.log(`用法：
  node tools/forge.mjs check <packDir> [--json]   集级门禁（重号/断崖/重复/泄露/容量）
  node tools/forge.mjs verify <packDir> [--max-ms N]  用当前求解器复算全部 solution_hash 与难度档（默认预算 2000 ms）
  node tools/forge.mjs build <type> --count N --pack NN [--sizes 15,10]   生成语料包`);
}

const [, , cmd, ...rest] = process.argv;
let code = 0;
try {
  if (cmd === 'check') code = cmdCheck(rest);
  else if (cmd === 'verify') code = cmdVerify(rest);
  else if (cmd === 'build') code = cmdBuild(rest);
  else {
    usage();
    code = 2;
  }
} catch (err) {
  console.error(err.message);
  code = 2;
}
process.exit(code);
