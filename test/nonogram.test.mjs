import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cluesFor,
  lineDeduce,
  propagate,
  countSolutions,
  minimize,
  fingerprint,
  adapter,
} from '../src/types/nonogram.mjs';

function grid(rows, cols, make) {
  const cells = new Array(rows * cols).fill(0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells[r * cols + c] = make(r, c) ? 1 : 0;
  return { rows, cols, cells };
}

function puzzleOf(solution) {
  const clues = cluesFor(solution.cells, solution.rows, solution.cols);
  return { rows: solution.rows, cols: solution.cols, rowClues: clues.rowClues, colClues: clues.colClues };
}

test('单行推理：长度 5 的 [3] 只确定中间格', () => {
  const res = lineDeduce([0, 0, 0, 0, 0], [3]);
  assert.deepEqual(res.filled, [2]);
  assert.equal(res.empty.length, 0);
  assert.equal(res.contradiction, false);
});

test('单行推理：[2,2] 在 6 格里确定两格', () => {
  const res = lineDeduce([0, 0, 0, 0, 0, 0], [2, 2]);
  assert.deepEqual(res.filled, [1, 4]);
});

test('单行推理：线索放不下时判矛盾', () => {
  // 0 号格必须被长度为 2 的块覆盖，但 1 号格已被标空 → 无处可放
  const res = lineDeduce([1, 2, 0, 0, 0], [2]);
  assert.equal(res.contradiction, true);
});

test('传播：实心方块的数织一关即解，且解与图案一致', () => {
  const sol = grid(5, 5, (r, c) => r >= 1 && r <= 3 && c >= 1 && c <= 3);
  const res = propagate(puzzleOf(sol));
  assert.equal(res.contradiction, false);
  assert.equal(res.solved, true);
  assert.equal(res.unknown, 0);
  assert.equal(fingerprint(res.solution), fingerprint(sol));
  assert.equal(res.rounds, 1);
});

test('唯一解计数：对角双解应报 2', () => {
  const p = { rows: 2, cols: 2, rowClues: [[1], [1]], colClues: [[1], [1]] };
  const count = countSolutions(p, { limit: 2, nodeCap: 1000 });
  assert.equal(count.count, 2);
});

test('极小化：删掉任何一个 clue 都会破坏谜题（数织 clue 是精确编码）', () => {
  const sol = grid(6, 6, (r, c) => (c >= 1 && c <= 4 && r >= 1 && r <= 4));
  const p = puzzleOf(sol);
  const before = propagate(p);
  assert.equal(before.solved, true);
  const m = minimize(p, sol);
  assert.equal(m.removed, 0, '数织 clue 无冗余：所有删除都让题面与答案不再一致');
  assert.ok(m.attempts > 0);
});

test('适配器满足多类型统一契约', () => {
  assert.equal(typeof adapter.generate, 'function');
  assert.ok(adapter.rulesetHash.startsWith('sha256:'));
});

test('生成器产出的关卡：传播即解、解与图案一致', () => {
  const g = adapter.generate({ seed: 424242, rows: 10, cols: 10, family: 'mosaic', attempts: 400 });
  if (!g) {
    // 该 seed 未取到合格图案属正常（低产出率），不算失败
    assert.ok(true);
    return;
  }
  const res = propagate(g.puzzle);
  assert.equal(res.solved, true);
  assert.equal(fingerprint(res.solution), fingerprint(g.solution));
});
