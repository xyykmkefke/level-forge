import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPack } from '../src/core/gate.mjs';
import { crossSizeSimilarity, isGridFingerprint, resampleFingerprint } from '../src/core/similarity.mjs';
import { buildPack, diffManifests } from '../src/core/manifest.mjs';
import { fingerprint, adapter, cluesFor } from '../src/types/nonogram.mjs';

function level(rows, cols, make, levelId, tier = 'D1', hash = null) {
  const cells = new Array(rows * cols).fill(0);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells[r * cols + c] = make(r, c) ? 1 : 0;
  const clues = cluesFor(cells, rows, cols);
  return {
    level_id: levelId,
    size: { rows, cols },
    puzzle: { rows, cols, rowClues: clues.rowClues, colClues: clues.colClues },
    solution: { rows, cols, cells },
    metrics: { rounds: 1, backtracks: 0, firstStepRatio: 1, clueCount: 2 },
    tier,
    solutionHash: hash || adapter.hashSolution({ rows, cols, cells }),
  };
}

test('门禁：包内同解直接阻断', () => {
  const a = level(4, 4, (r, c) => r === 1, 'x-001');
  const b = level(4, 4, (r, c) => r === 1, 'x-002'); // 同解
  const { puzzles, manifest } = buildPack({ outDir: 'tmp-gate-test', packId: 'gate-test', type: 'nonogram', adapter, levels: [a, b] });
  const report = checkPack({ manifest, puzzlesJson: puzzles, answers: { 'x-001': a.solution, 'x-002': b.solution }, adapter });
  assert.equal(report.summary.block >= 1, true);
  assert.equal(report.summary.passed, false);
});

test('门禁：题面里写入答案指纹会被抓住', () => {
  const a = level(4, 4, (r, c) => c === 2, 'y-001');
  const { puzzles, manifest } = buildPack({ outDir: 'tmp-gate-test', packId: 'gate-test-2', type: 'nonogram', adapter, levels: [a] });
  const leaked = JSON.parse(JSON.stringify(puzzles));
  leaked.levels[0].note = fingerprint(a.solution).replace(/\n/g, '');
  const report = checkPack({ manifest, puzzlesJson: leaked, answers: { 'y-001': a.solution }, adapter });
  const leak = report.checks.find((c) => c.id === 'answer-leak');
  assert.equal(leak.severity, 'block');
});

test('门禁：难度断崖只告警不阻断', () => {
  const a = level(4, 4, (r, c) => r === 0, 'z-001', 'D1');
  const b = level(4, 4, (r, c) => c === 0, 'z-002', 'D4');
  const { puzzles, manifest } = buildPack({ outDir: 'tmp-gate-test', packId: 'gate-test-3', type: 'nonogram', adapter, levels: [a, b] });
  const report = checkPack({ manifest, puzzlesJson: puzzles, answers: { 'z-001': a.solution, 'z-002': b.solution }, adapter });
  assert.equal(report.summary.warn >= 1, true);
  assert.equal(report.summary.passed, true);
});

test('门禁：跨尺寸同图案只告警不阻断', () => {
  const bands = (rows) => (r, c) => {
    const unit = rows / 5;
    if (r < unit || r >= rows - unit) return true;
    return r >= unit * 2 && r < unit * 3 && c >= unit && c < rows - unit;
  };
  const big = level(15, 15, bands(15), 'cs-001');
  const small = level(10, 10, bands(10), 'cs-002');
  const { puzzles, manifest } = buildPack({ outDir: 'tmp-gate-test', packId: 'gate-test-cross', type: 'nonogram', adapter, levels: [big, small] });
  const report = checkPack({ manifest, puzzlesJson: puzzles, answers: { 'cs-001': big.solution, 'cs-002': small.solution }, adapter });
  const cross = report.checks.filter((c) => c.id === 'theme-repeat-cross-size' && c.severity === 'warn');
  assert.equal(cross.length >= 1, true);
  assert.equal(cross[0].details.crossSize, true);
  assert.equal(report.summary.passed, true);
});

test('相似度：跨尺寸重采样成 12×12，单行指纹不参与', () => {
  const bands = (rows) => {
    const lines = [];
    for (let r = 0; r < rows; r++) {
      let line = '';
      for (let c = 0; c < rows; c++) {
        const unit = rows / 5;
        const on = r < unit || r >= rows - unit || (r >= unit * 2 && r < unit * 3 && c >= unit && c < rows - unit);
        line += on ? '#' : '.';
      }
      lines.push(line);
    }
    return lines.join('\n');
  };
  const big = bands(15);
  const small = bands(10);
  assert.equal(resampleFingerprint(big).length, 144);
  assert.equal(crossSizeSimilarity(big, small) >= 0.9, true);
  assert.equal(isGridFingerprint(big), true);
  assert.equal(isGridFingerprint('10x10|n2|ULDR'), false);
  assert.equal(crossSizeSimilarity('10x10|n2|UL', '11x11|n3|DR'), 0);
});

test('manifest diff：加关 / 删关 / 难度漂移', () => {
  const a = level(4, 4, (r, c) => r === 0, 'd-001', 'D1');
  const b = level(4, 4, (r, c) => c === 0, 'd-002', 'D2');
  const p1 = buildPack({ outDir: 'tmp-gate-test', packId: 'diff-a', type: 'nonogram', adapter, levels: [a] });
  const p2 = buildPack({ outDir: 'tmp-gate-test', packId: 'diff-b', type: 'nonogram', adapter, levels: [{ ...a, tier: 'D3' }, b] });
  const diff = diffManifests(p1.manifest, p2.manifest);
  assert.equal(diff.difficulty_shift.length, 1);
  assert.equal(diff.added.length, 1);
  assert.equal(diff.removed.length, 0);
});
