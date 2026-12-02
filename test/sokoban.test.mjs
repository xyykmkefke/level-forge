// 推箱子适配器的硬约束：解析、求解最短推数、静态死格、生成可解且最短解法唯一、计划可复放。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseMap, toMap, solve, generate, countSolutions, fingerprint, hashSolution, adapter, tierByPushes, frozenDeadlock } from '../src/types/sokoban.mjs';

const MAP = ['#######', '#     #', '# .$@ #', '#     #', '#######'];

test('地图解析与回写对称', () => {
  const puzzle = parseMap(MAP);
  assert.equal(puzzle.rows, 5);
  assert.equal(puzzle.cols, 7);
  assert.deepEqual(puzzle.boxes.length, 1);
  assert.ok(puzzle.player > 0);
  assert.deepEqual(toMap(puzzle), MAP);
});

test('一步推入目标：最短推数 1 且最短解唯一', () => {
  const puzzle = parseMap(MAP);
  const res = solve(puzzle, { countPlans: true });
  assert.equal(res.solvable, true);
  assert.equal(res.pushes, 1);
  assert.equal(res.ways, 1);
  assert.equal(res.plan.length, 1);
  const counted = countSolutions(puzzle, { limit: 2 });
  assert.equal(counted.count, 1);
});

test('箱子卡在角上（且角不是目标）判为不可解', () => {
  const puzzle = parseMap(['#######', '#$    #', '#     #', '#   . #', '#    @#', '#######']);
  const res = solve(puzzle);
  assert.equal(res.solvable, false);
  assert.equal(res.pushes, null);
});

test('两箱互不相干：交错顺序算同一条解，动作集合唯一', () => {
  const puzzle = parseMap([
    '##########',
    '#  $  .  #',
    '#        #',
    '#  $  .  #',
    '#      @ #',
    '##########',
  ]);
  const res = solve(puzzle, { countPlans: true });
  assert.equal(res.solvable, true);
  assert.equal(res.pushes, 6);
  assert.equal(res.ways, 2, '两种推箱顺序 → 两条最短序列');
  assert.equal(res.actions, 1, '但推箱动作集合只有一条 → 判为唯一解');
});

test('生成的关卡可解、最短解唯一、推法能真正复原目标', () => {
  const g = generate({ seed: 'unit-1', rows: 9, cols: 9, boxes: 2, pulls: 40, attempts: 200, wallDensity: 0.25, minPushes: 6 });
  assert.ok(g, '生成器应产出一关');
  const puzzle = g.puzzle;
  const res = solve(puzzle, { countPlans: true });
  assert.equal(res.solvable, true);
  assert.equal(res.actions, 1, '最短推法的推箱动作集合应唯一（交错顺序不计）');
  assert.equal(res.pushes, g.metrics.pushes);

  // 复放：按计划逐推，最终每个箱子都落在目标点上
  let boxes = puzzle.boxes.slice();
  for (const step of res.plan) {
    assert.ok(boxes.includes(step.box), '计划里的箱子必须在当前位置上');
    assert.ok(puzzle.floor[step.dest], '目标格必须是地板');
    boxes = boxes.filter((b) => b !== step.box).concat(step.dest).sort((a, b) => a - b);
  }
  assert.equal(boxes.every((b) => puzzle.goals[b] === 1), true);
});

test('同种子重建结果一致（可复算）', () => {
  const opts = { seed: 'unit-2', rows: 9, cols: 9, boxes: 2, pulls: 40, attempts: 200, wallDensity: 0.25, minPushes: 6 };
  const a = generate(opts);
  const b = generate(opts);
  assert.deepEqual(a.solution.board, b.solution.board);
  assert.equal(a.metrics.pushes, b.metrics.pushes);
  assert.equal(hashSolution(a.solution), hashSolution(b.solution));
});

test('指纹取自玩法（盘面规模+箱数+推箱方向序列），不看墙形', () => {
  const puzzle = parseMap(MAP);
  const res = solve(puzzle, { countPlans: true });
  const sol = { board: toMap(puzzle), plan: res.plan, pushes: res.pushes };
  const fp = fingerprint(sol);
  assert.equal(fp, `${MAP.length}x${MAP[0].length}|n1|${res.plan.map((p) => p.dir).join('')}`);
  // 同关同解必须同指纹；换一条推法（方向序列不同）指纹必须变
  assert.equal(fingerprint({ ...sol, plan: res.plan.map((p) => ({ ...p })) }), fp);
  assert.notEqual(fingerprint({ ...sol, plan: [...res.plan, { box: 0, dest: 0, dir: 'U' }] }), fp);
});

test('冻结死锁：墙角箱子判死，开阔地箱子不判死，目标上的箱子不判死', () => {
  const corner = parseMap(['#####', '#@  #', '#$  #', '###.#', '#####']);
  assert.equal(frozenDeadlock(corner, corner.boxes), true);

  const open = parseMap(['#####', '#@$ #', '#  .#', '#   #', '#####']);
  assert.equal(frozenDeadlock(open, open.boxes), false);

  const onGoal = parseMap(['#####', '#@  #', '#   #', '###*#', '#####']);
  assert.equal(frozenDeadlock(onGoal, onGoal.boxes), false);
});

test('分档口径：按最短推数落档', () => {
  assert.equal(tierByPushes(6), 'D1');
  assert.equal(tierByPushes(9), 'D2');
  assert.equal(tierByPushes(20), 'D3');
  assert.equal(tierByPushes(33), 'D4');
  assert.equal(tierByPushes(50), 'D5');
});

test('契约能力位：搜索型不声明「无猜」与「极小化」', () => {
  assert.equal(adapter.capabilities.uniqueness, 'plan-count');
  assert.equal(adapter.capabilities.noGuess, false);
  assert.equal(adapter.capabilities.minimize, 'not-applicable');
});
