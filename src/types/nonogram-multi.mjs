// 多解数织：同一套 run-length 线索，但允许 2..maxSolutions 个解（B 口径）。
// 设计族（心形/房子/汉字…）在传播口径下必然欠定，这里只保证「解数有界」，由消费者按线索校验通关。
import { assertAdapter } from '../core/contract.mjs';
import { hashTagged, stableStringify } from '../core/hash.mjs';
import * as base from './nonogram.mjs';

export const TYPE = 'nonogram-multi';
export const SOLVER_VERSION = base.SOLVER_VERSION;
export const MAX_SOLUTIONS = 12;

export const RULESET = Object.freeze({
  ...base.RULESET,
  type: TYPE,
  completeness: 'sound-not-complete',
  multi: { maxSolutions: MAX_SOLUTIONS, check: 'clue-satisfaction' },
});
export const RULESET_HASH = hashTagged(stableStringify(RULESET));

export const capabilities = Object.freeze({
  uniqueness: 'bounded-multi',
  maxSolutions: MAX_SOLUTIONS,
  noGuess: false,
  noGuessReason: '设计族题面在行传播下欠定，通关需要试探；解数上限 12',
  minimize: 'none',
  minimizeReason: '多解题删线索会改变解集，不做极小化',
});

export function packPuzzle(puzzle) {
  return {
    ...base.packPuzzle(puzzle),
    solution_count: puzzle.meta?.solutionCount ?? null,
    bounded_multi: true,
  };
}

// 把 0/1 答案转成求解器三态（0 是 UNKNOWN，空格必须显式标 EMPTY）
export function initialCells(solution) {
  const out = new Uint8Array(solution.cells.length);
  solution.cells.forEach((v, i) => { out[i] = v ? base.FILLED : base.EMPTY; });
  return out;
}

export const adapter = assertAdapter({
  type: TYPE,
  solverVersion: SOLVER_VERSION,
  rulesetHash: RULESET_HASH,
  capabilities,
  generate: base.generate,
  propagate: base.propagate,
  countSolutions: base.countSolutions,
  minimize: base.minimize,
  metrics: base.metrics,
  packPuzzle,
  unpackPuzzle: base.unpackPuzzle,
  initialCells,
  fingerprint: base.fingerprint,
  hashSolution: base.hashSolution,
  render: base.render,
});
