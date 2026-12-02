// 复核：传播停住的样本到底是「唯一解但传播弱」还是「题面本身欠定」。
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { refute } from '../src/core/refute.mjs';
import { cluesFor, propagate, countSolutions } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const N = Number(process.argv[2] ?? 6);
const out = [];
for (const family of FAMILY_IDS) {
  const rng = mulberry32(seedFromString(`refute-${family}`));
  let checked = 0;
  for (let i = 0; i < 60 && checked < N; i++) {
    const pattern = samplePattern(rng, { rows: 15, cols: 15, family });
    const puzzle = { rows: 15, cols: 15, ...cluesFor(pattern.cells, 15, 15) };
    const base = propagate(puzzle);
    if (base.solved || base.contradiction) continue;
    checked++;
    const counted = countSolutions(puzzle, { limit: 3, nodeCap: 30000 });
    const deep = refute(puzzle, { maxBacktracks: 500, maxMs: 1500 });
    out.push({
      family,
      unknown: base.unknown,
      solutionsFound: counted.count,
      exhausted: counted.exhausted,
      deepSolved: deep.solved,
      deepAmbiguous: deep.ambiguous,
      deepBacktracks: deep.backtracks,
      deepTimedOut: deep.timedOut,
    });
  }
}
const byFamily = {};
for (const r of out) {
  const f = (byFamily[r.family] ??= { cases: 0, multiSolution: 0, singleSolution: 0, deepSolved: 0, deepAmbiguous: 0, timedOut: 0 });
  f.cases++;
  if (r.solutionsFound >= 2) f.multiSolution++;
  else f.singleSolution++;
  if (r.deepSolved) f.deepSolved++;
  if (r.deepAmbiguous) f.deepAmbiguous++;
  if (r.deepTimedOut) f.timedOut++;
}
console.log(JSON.stringify({ cases: out.length, byFamily, sample: out.slice(0, 8) }, null, 2));
