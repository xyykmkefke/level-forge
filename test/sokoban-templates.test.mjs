// 底板模板的硬约束：尺寸正确、外圈全是墙、隔墙模板确实留了门洞。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBoard, TEMPLATES } from '../src/types/sokoban-templates.mjs';
import { mulberry32 } from '../src/core/rng.mjs';

function borderAllWalls(board) {
  for (let c = 0; c < board.cols; c++) {
    if (board.floor[0 * board.cols + c] !== 0) return false;
    if (board.floor[(board.rows - 1) * board.cols + c] !== 0) return false;
  }
  for (let r = 0; r < board.rows; r++) {
    if (board.floor[r * board.cols + 0] !== 0) return false;
    if (board.floor[r * board.cols + (board.cols - 1)] !== 0) return false;
  }
  return true;
}

test('五种模板都产出正确尺寸且外圈封闭的底板', () => {
  for (const template of TEMPLATES) {
    const board = makeBoard(template, mulberry32(11), 12, 12, { wallDensity: 0.2 });
    assert.equal(board.rows, 12);
    assert.equal(board.cols, 12);
    assert.ok(board.floor.length === 144);
    assert.equal(borderAllWalls(board), true, `${template} 外圈必须是墙`);
  }
});

test('双隔墙模板在两个门洞上都是地板（否则整张地图切断）', () => {
  const board = makeBoard('double', mulberry32(21), 12, 12);
  const leftCol = Math.max(3, Math.floor(12 * 0.35));
  const rightCol = Math.min(12 - 4, Math.floor(12 * 0.65));
  let leftDoors = 0;
  let rightDoors = 0;
  for (let r = 1; r < 11; r++) {
    if (board.floor[r * 12 + leftCol]) leftDoors++;
    if (board.floor[r * 12 + rightCol]) rightDoors++;
  }
  assert.ok(leftDoors >= 1, '左隔墙至少一个门洞');
  assert.ok(rightDoors >= 1, '右隔墙至少一个门洞');
});

test('墙块模板会把内部若干格改成墙，但边界不动', () => {
  const board = makeBoard('block', mulberry32(31), 12, 12, { blocks: 3 });
  let walls = 0;
  for (let i = 0; i < board.floor.length; i++) if (!board.floor[i]) walls++;
  const borderWalls = 2 * 12 + 2 * (12 - 2);
  assert.ok(walls > borderWalls, '墙数应多于纯外圈');
  assert.equal(borderAllWalls(board), true);
});
