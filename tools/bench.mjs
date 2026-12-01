// 基准测量：对已落地语料包逐关复算，量传播/计数耗时与一致率，输出可入档的 JSON。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPack } from '../src/core/manifest.mjs';
import { adapter as nonogram } from '../src/types/nonogram.mjs';
import { adapter as sudoku } from '../src/types/sudoku.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ADAPTERS = { nonogram, sudoku };

function pct(list, p) {
  const sorted = list.slice().sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx];
}

function measure(type, packName, countSample) {
  const pack = readPack(path.join(ROOT, 'levels', type, packName));
  const adapter = ADAPTERS[type];
  const propTimes = [];
  const countTimes = [];
  let mismatchHash = 0;
  let mismatchCount = 0;
  let sampled = 0;
  for (const lv of pack.puzzles.levels) {
    const puzzle = adapter.unpackPuzzle(lv);
    const t0 = process.hrtime.bigint();
    const res = adapter.propagate(puzzle);
    const t1 = process.hrtime.bigint();
    propTimes.push(Number(t1 - t0) / 1e6);
    if (!res.solved || adapter.hashSolution(res.solution) !== lv.solution_hash) mismatchHash++;
    if (sampled < countSample) {
      const t2 = process.hrtime.bigint();
      const c = adapter.countSolutions(puzzle, { limit: 2, nodeCap: 20000 });
      const t3 = process.hrtime.bigint();
      countTimes.push(Number(t3 - t2) / 1e6);
      if (c.count !== 1 || !c.exhausted) mismatchCount++;
      sampled++;
    }
  }
  return {
    pack_id: pack.manifest.pack_id,
    levels: pack.puzzles.levels.length,
    tiers: pack.manifest.difficulty_curve.tiers,
    propagate_ms: {
      p50: +pct(propTimes, 50).toFixed(3),
      p95: +pct(propTimes, 95).toFixed(3),
      max: +Math.max(...propTimes).toFixed(3),
    },
    count_ms: {
      sampled,
      p50: +pct(countTimes, 50).toFixed(3),
      p95: +pct(countTimes, 95).toFixed(3),
      max: +Math.max(...countTimes).toFixed(3),
    },
    hash_mismatch: mismatchHash,
    independent_uniqueness_mismatch: mismatchCount,
  };
}

const result = {
  measured_at: new Date().toISOString(),
  packs: [measure('nonogram', 'pack-01', 40), measure('sudoku', 'pack-01', 100)],
};
const out = path.join(ROOT, 'docs', 'F0-测量-2026-12-02.json');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(result, null, 2) + '\n', 'utf8');
console.log(JSON.stringify(result, null, 2));
