import test from 'node:test';
import assert from 'node:assert/strict';
import { generate, countSolutions, humanSolve, minimize, adapter } from '../src/types/sudoku.mjs';
import { judge } from '../src/core/oracle.mjs';

test('数独：生成的题唯一解，且单候选可解', () => {
  const g = generate({ seed: 11, targetClues: 24 });
  const count = countSolutions(g.puzzle, { limit: 2, nodeCap: 20000 });
  assert.equal(count.count, 1);
  const human = humanSolve(g.puzzle.givens);
  assert.equal(human.solved, true);
  assert.deepEqual(human.cells, g.solution);
});

test('数独：随机删掉一个给定后可能不再唯一（说明唯一解不是白给的）', () => {
  const g = generate({ seed: 12, targetClues: 50 });
  let broke = false;
  for (let i = 0; i < 81; i++) {
    if (!g.puzzle.givens[i]) continue;
    const givens = g.puzzle.givens.slice();
    givens[i] = 0;
    const count = countSolutions({ givens }, { limit: 2, nodeCap: 20000 });
    if (count.count !== 1) {
      broke = true;
      break;
    }
  }
  assert.equal(broke, true);
});

test('数独：极小化前后都唯一且可解', () => {
  const g = generate({ seed: 13, targetClues: 30 });
  const m = minimize(g.puzzle);
  const count = countSolutions(m.puzzle, { limit: 2, nodeCap: 20000 });
  assert.equal(count.count, 1);
  const human = humanSolve(m.puzzle.givens);
  assert.equal(human.solved, true);
  assert.ok(m.attempts > 0);
});

test('数独：走完 oracle 四步判定', () => {
  const g = generate({ seed: 14, targetClues: 28 });
  const j = judge(adapter, { puzzle: g.puzzle, solution: g.solution });
  assert.equal(j.ok, true);
  assert.equal(j.steps.unique.ok, true);
  assert.equal(j.steps.noguess.ok, true);
  assert.ok(['D1', 'D2', 'D3', 'D4', 'D5'].includes(j.tier));
});
