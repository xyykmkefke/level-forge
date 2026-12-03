// Oracle：四步串行判定（唯一解 → 无猜可解 → 极小化 → 难度归级），顺序换不得。
import { tierFor, difficultyScore } from './difficulty.mjs';

export const JUDGE_STEPS = ['unique', 'noguess', 'minimize', 'difficulty'];

/**
 * @param adapter 类型适配器
 * @param puzzle 待判关卡
 * @param solution 出题时记录的答案（用于比对，不进发布包）
 */
export function judge(adapter, { puzzle, solution, minimize = true, nodeCap = null }) {
  const caps = adapter.capabilities || {};
  const cap = nodeCap ?? caps.nodeCap ?? 5000;
  const target = adapter.fingerprint(solution);
  const steps = {};
  let prop = adapter.propagate(puzzle);

  // ① 唯一解
  let uniqueOk = false;
  let method = 'propagation';
  let count = null;
  let nodes = null;
  let exhausted = null;
  if (caps.uniqueness === 'bounded-multi') {
    // 多解口径：答案自身必须满足线索，且解数有界（≤ maxSolutions）；不要求传播唯一
    method = 'bounded-count';
    const seedCells = adapter.initialCells ? adapter.initialCells(solution) : undefined;
    const self = adapter.propagate(puzzle, seedCells ? { cells: seedCells } : undefined);
    const selfOk = !self.contradiction && self.solution && adapter.fingerprint(self.solution) === target;
    const res = adapter.countSolutions(puzzle, { limit: caps.maxSolutions + 1, nodeCap: cap });
    count = res.count;
    nodes = res.nodes;
    exhausted = res.exhausted;
    uniqueOk = Boolean(selfOk) && res.exhausted && res.count <= caps.maxSolutions;
  } else if (caps.uniqueness === 'plan-count') {
    // 搜索型：唯一性 = 最短解序列唯一，只能靠计数
    method = 'plan-count';
    const res = adapter.countSolutions(puzzle, { limit: 2, nodeCap: cap });
    count = res.count;
    nodes = res.nodes;
    exhausted = res.exhausted;
    uniqueOk = res.count === 1;
  } else if (prop.solved) {
    uniqueOk = adapter.fingerprint(prop.solution) === target;
  } else {
    method = 'search';
    const res = adapter.countSolutions(puzzle, { limit: 2, nodeCap: cap });
    count = res.count;
    nodes = res.nodes;
    exhausted = res.exhausted;
    uniqueOk = res.count === 1;
  }
  steps.unique = {
    ok: uniqueOk,
    method,
    count,
    nodes,
    exhausted,
    unknown: prop.unknown,
    contradiction: prop.contradiction,
  };
  if (!uniqueOk) {
    return { ok: false, rejectedAt: 'unique', steps, solutionHash: adapter.hashSolution(solution) };
  }

  // ② 无猜可解（传播到不动点，UNKNOWN 归零）；搜索型谜题不适用
  let noguessOk = true;
  if (caps.noGuess === false) {
    steps.noguess = { applicable: false, reason: caps.noGuessReason || '该类型无「无猜可解」概念' };
  } else {
    noguessOk = prop.solved && prop.unknown === 0 && !prop.contradiction;
    steps.noguess = {
      ok: noguessOk,
      rounds: prop.rounds,
      unknown: prop.unknown,
      firstStepRatio: prop.firstStepRatio,
    };
    if (!noguessOk) {
      return { ok: false, rejectedAt: 'noguess', steps, solutionHash: adapter.hashSolution(solution) };
    }
  }

  // ③ 极小化（删线索后必须仍唯一且与答案一致，否则视为换了一关）
  let finalPuzzle = puzzle;
  let removed = 0;
  if (caps.minimize === 'not-applicable' || caps.minimize === 'none') {
    steps.minimize = { applicable: false, reason: caps.minimizeReason || '该类型没有可删的冗余线索' };
  } else if (minimize) {
    const m = adapter.minimize(puzzle, solution);
    const after = adapter.propagate(m.puzzle);
    const stillOk = after.solved && !after.contradiction && adapter.fingerprint(after.solution) === target;
    steps.minimize = { attempts: m.attempts, removed: m.removed, verified: stillOk };
    if (!stillOk) {
      return { ok: false, rejectedAt: 'minimize', steps, solutionHash: adapter.hashSolution(solution) };
    }
    finalPuzzle = m.puzzle;
    removed = m.removed;
  } else {
    steps.minimize = { skipped: true };
  }

  // ④ 难度归级（搜索型可自带分档口径）
  const metrics = adapter.metrics(finalPuzzle, solution);
  const tier = metrics.tier ?? tierFor(metrics);
  steps.difficulty = { tier, metrics, score: difficultyScore(metrics) };

  return {
    ok: true,
    steps,
    puzzle: finalPuzzle,
    metrics,
    tier,
    removed,
    solutionHash: adapter.hashSolution(solution),
  };
}
