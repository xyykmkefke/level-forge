import test from 'node:test';
import assert from 'node:assert/strict';
import { assertCapabilities, ContractError, MINIMIZE_MODES } from '../src/core/contract.mjs';
import { judge } from '../src/core/oracle.mjs';
import { adapter as nonogram } from '../src/types/nonogram.mjs';
import { adapter as nonogramMulti } from '../src/types/nonogram-multi.mjs';
import { adapter as sudoku } from '../src/types/sudoku.mjs';
import { adapter as sokoban, parseMap, solve } from '../src/types/sokoban.mjs';

test('能力位是枚举：三类各自声明怎么证唯一、怎么极小化', () => {
  assert.equal(nonogram.capabilities.minimize, 'clue-deletion');
  assert.equal(sudoku.capabilities.minimize, 'clue-deletion');
  assert.equal(sokoban.capabilities.minimize, 'not-applicable');
  assert.equal(sokoban.capabilities.noGuess, false);
  assert.ok(sokoban.capabilities.noGuessReason.length > 0);
  for (const mode of [nonogram.capabilities.minimize, sudoku.capabilities.minimize, sokoban.capabilities.minimize]) {
    assert.ok(MINIMIZE_MODES.includes(mode));
  }
});

test('非法能力位在装配时就被拒（不再靠 oracle 运行时猜）', () => {
  assert.throws(() => assertCapabilities({ uniqueness: 'propagate', noGuess: true, minimize: false }, 'x'), ContractError);
  assert.throws(() => assertCapabilities({ uniqueness: 'magic', noGuess: true, minimize: 'none' }, 'x'), ContractError);
  assert.throws(() => assertCapabilities({ uniqueness: 'propagate', noGuess: false, minimize: 'none', minimizeReason: 'x' }, 'x'), ContractError);
  assert.doesNotThrow(() =>
    assertCapabilities({ uniqueness: 'propagate', noGuess: false, minimize: 'none', noGuessReason: 'a', minimizeReason: 'x' }, 'x'),
  );
});

test('oracle 对 not-applicable 走「不适用 + 理由」，不调用极小化', () => {
  const puzzle = parseMap(['#####', '#@$.#', '#####']);
  const res = solve(puzzle, { countPlans: true });
  const solution = { board: ['#####', '#@ $#', '#####'], plan: res.plan, pushes: res.pushes };
  // 答案盘面按实际推法写：箱子被推到目标格
  const g = sokoban.render(puzzle, { state: { boxes: res.plan.length ? [res.plan[res.plan.length - 1].dest] : puzzle.boxes } });
  const j = judge(sokoban, { puzzle, solution: { ...solution, board: g.ascii.split('\n') } });
  assert.equal(j.steps.minimize.applicable, false);
  assert.ok(String(j.steps.minimize.reason).includes('地图即题面'));
  assert.equal(j.steps.noguess.applicable, false);
});

test('oracle 对 clue-deletion 仍走真实极小化路径', () => {
  const puzzle = { rows: 3, cols: 3, rowClues: [[3], [], []], colClues: [[1], [1], [1]] };
  const solution = { rows: 3, cols: 3, cells: Uint8Array.from([1, 1, 1, 0, 0, 0, 0, 0, 0]) };
  const j = judge(nonogram, { puzzle, solution, minimize: true });
  assert.equal(j.ok, true);
  assert.equal(typeof j.steps.minimize.attempts, 'number');
  assert.equal(typeof j.steps.minimize.removed, 'number');
});

test('bounded-multi：解数在 2..maxSolutions 内即通过，不再要求传播唯一', () => {
  // 3×3 上有两个解：两条对角线各填两格
  const puzzle = { rows: 3, cols: 3, rowClues: [[1], [], [1]], colClues: [[1], [], [1]] };
  const solution = { rows: 3, cols: 3, cells: Uint8Array.from([1, 0, 0, 0, 0, 0, 0, 0, 1]) };
  const j = judge(nonogramMulti, { puzzle, solution, minimize: false });
  assert.equal(j.steps.unique.ok, true);
  assert.equal(j.steps.unique.method, 'bounded-count');
  assert.equal(j.steps.unique.count, 2);
  assert.equal(j.steps.noguess.applicable, false);
  assert.equal(j.steps.minimize.applicable, false);
});

test('bounded-multi 缺 maxSolutions 在装配时被拒', () => {
  assert.throws(
    () => assertCapabilities({ uniqueness: 'bounded-multi', noGuess: false, noGuessReason: 'x', minimize: 'none', minimizeReason: 'x' }, 'x'),
    ContractError,
  );
});
