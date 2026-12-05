// 资产包：puzzles.json（题面，不含答案）+ manifest.json（两级字段）+ curve.csv。
import fs from 'node:fs';
import path from 'node:path';

export function makeLevelId(type, packNo, index) {
  return `${type}-p${String(packNo).padStart(2, '0')}-${String(index).padStart(3, '0')}`;
}

// 曲线表按题型给指标列：数织用求解往返，推箱子用推数/箱数/搜索节点。
// 早前推箱子包也套用数织表头，导致 rounds/backtracks 恒为 0，曲线形同废纸。
const CURVE_COLUMNS = {
  nonogram: ['rounds', 'backtracks', 'first_step_ratio', 'clue_count'],
  sudoku: ['rounds', 'backtracks', 'first_step_ratio', 'clue_count'],
  sokoban: ['pushes', 'boxes', 'nodes'],
  'sokoban-multi': ['pushes', 'boxes', 'nodes'],
};

export function curveCsv(levels, type) {
  const cols = CURVE_COLUMNS[type] || CURVE_COLUMNS.nonogram;
  const rows = [`index,level_id,rows,cols,difficulty_tier,${cols.join(',')}`];
  for (let i = 0; i < levels.length; i++) {
    const lv = levels[i];
    rows.push(
      [i, lv.level_id, lv.size.rows, lv.size.cols, lv.tier, ...cols.map((c) => lv.metrics?.[c] ?? '')].join(',')
    );
  }
  return rows;
}

export function buildPack({ outDir, packId, type, adapter, levels, generatorVersion = 'level-forge/0.1.0', createdAt }) {
  if (!levels.length) throw new Error('空包不能发布');
  const created = createdAt || new Date().toISOString();
  const puzzles = {
    pack_id: packId,
    type,
    ruleset_hash: adapter.rulesetHash,
    solver_version: adapter.solverVersion,
    level_count: levels.length,
    shard: { index: 0, of: 1 },
    levels: levels.map((lv, i) => ({
      level_id: lv.level_id,
      index: i,
      size: lv.size,
      difficulty_tier: lv.tier,
      solution_hash: lv.solutionHash,
      ...adapter.packPuzzle(lv.puzzle),
    })),
  };

  const tierCounts = {};
  for (const lv of levels) tierCounts[lv.tier] = (tierCounts[lv.tier] || 0) + 1;

  const manifest = {
    pack_id: packId,
    type,
    level_count: levels.length,
    ruleset_hash: adapter.rulesetHash,
    solver_version: adapter.solverVersion,
    generator_version: generatorVersion,
    created_at: created,
    difficulty_curve: { tiers: tierCounts },
    levels: levels.map((lv, i) => ({
      index: i,
      level_id: lv.level_id,
      size: lv.size,
      solution_hash: lv.solutionHash,
      difficulty_tier: lv.tier,
      metrics: lv.metrics,
      retired: false,
    })),
  };

  const curve = curveCsv(levels, type);

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'puzzles.json'), JSON.stringify(puzzles, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(outDir, 'curve.csv'), curve.join('\n') + '\n', 'utf8');
  return { puzzles, manifest };
}

export function readPack(packDir) {
  const puzzles = JSON.parse(fs.readFileSync(path.join(packDir, 'puzzles.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(packDir, 'manifest.json'), 'utf8'));
  return { puzzles, manifest };
}

export function readIndex(indexPath) {
  if (!fs.existsSync(indexPath)) return {};
  return JSON.parse(fs.readFileSync(indexPath, 'utf8'));
}

export function writeIndex(indexPath, index) {
  fs.mkdirSync(path.dirname(indexPath), { recursive: true });
  const sorted = Object.fromEntries(Object.entries(index).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(indexPath, JSON.stringify(sorted, null, 2) + '\n', 'utf8');
}

// 版本 diff：加关 / 删关 / 难度漂移 / 解变更
export function diffManifests(oldManifest, newManifest) {
  const byId = (m) => new Map((m.levels || []).map((lv) => [lv.level_id, lv]));
  const a = byId(oldManifest);
  const b = byId(newManifest);
  const added = [];
  const removed = [];
  const difficultyShift = [];
  const solutionChanged = [];
  for (const [id, lv] of b) {
    if (!a.has(id)) added.push({ level_id: id, tier: lv.difficulty_tier });
    else {
      const old = a.get(id);
      if (old.difficulty_tier !== lv.difficulty_tier) {
        difficultyShift.push({ level_id: id, from: old.difficulty_tier, to: lv.difficulty_tier });
      }
      if (old.solution_hash !== lv.solution_hash) {
        solutionChanged.push({ level_id: id, from: old.solution_hash, to: lv.solution_hash });
      }
    }
  }
  for (const [id] of a) if (!b.has(id)) removed.push({ level_id: id, retired: true });
  return { added, removed, difficulty_shift: difficultyShift, solution_changed: solutionChanged };
}
