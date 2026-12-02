import test from 'node:test';
import assert from 'node:assert/strict';
import { refute } from '../src/core/refute.mjs';
import { propagate } from '../src/types/nonogram.mjs';

const SOLVABLE = { rows: 1, cols: 3, rowClues: [[3]], colClues: [[1], [1], [1]] };
// 2×2 只给两条 1：四个格子里任意一条对角线都成立，题面本身欠定
const AMBIGUOUS = { rows: 2, cols: 2, rowClues: [[1], [1]], colClues: [[1], [1]] };

test('传播就能解完的题目：反证不产生回溯', () => {
  const base = propagate(SOLVABLE);
  assert.equal(base.solved, true);
  const r = refute(SOLVABLE, { maxBacktracks: 20, maxMs: 100 });
  assert.equal(r.solved, true);
  assert.equal(r.backtracks, 0);
  assert.equal(r.depth, 0);
});

test('零预算时停在不动点，不硬猜', () => {
  const r = refute(AMBIGUOUS, { maxBacktracks: 0, maxMs: 50 });
  assert.equal(r.solved, false);
  assert.equal(r.backtracks, 0);
});

test('欠定题面：两侧都不矛盾时判 ambiguous，而不是猜出一个解', () => {
  const r = refute(AMBIGUOUS, { maxBacktracks: 20, maxMs: 50 });
  assert.equal(r.solved, false);
  assert.equal(r.ambiguous, true);
});

test('同题同预算结果可复现', () => {
  const a = refute(AMBIGUOUS, { maxBacktracks: 5, maxMs: 50 });
  const b = refute(AMBIGUOUS, { maxBacktracks: 5, maxMs: 50 });
  assert.deepEqual({ ...a, cells: null }, { ...b, cells: null });
});
