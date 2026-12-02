// 有界反证实验：只测「加不加反证」的数据，不改默认口径。
// 每族固定采样，记录传播基线、三档反证预算的救援率、反证次数与唯一性。

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mulberry32, seedFromString } from '../src/core/rng.mjs';
import { refute } from '../src/core/refute.mjs';
import { cluesFor, propagate, countSolutions, metrics, UNKNOWN } from '../src/types/nonogram.mjs';
import { FAMILY_IDS, FAMILY_LABELS, samplePattern } from '../src/types/nonogram-patterns.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_PER_FAMILY = Number(process.env.SAMPLES ?? 100);
const MAX_MS = Number(process.env.MAXMS ?? 80);
const ROWS = 15;
const COLS = 15;
const BUDGETS = [0, 5, 20];

const families = [];
for (const family of FAMILY_IDS) {
  const rng = mulberry32(seedFromString(`refute-${family}`));
  const row = {
    family,
    label: FAMILY_LABELS[family],
    samples: 0,
    baselineSolved: 0,
    baselineUnknownAvg: 0,
    rescued: Object.fromEntries(BUDGETS.map((b) => [b, 0])),
    uniqueAndMatched: Object.fromEntries(BUDGETS.map((b) => [b, 0])),
    ambiguous: Object.fromEntries(BUDGETS.map((b) => [b, 0])),
    timedOut: Object.fromEntries(BUDGETS.map((b) => [b, 0])),
    backtracksAvg: Object.fromEntries(BUDGETS.map((b) => [b, 0])),
    tiersOfRescued: {},
    examples: [],
  };
  for (let i = 0; i < SAMPLE_PER_FAMILY; i++) {
    const pattern = samplePattern(rng, { rows: ROWS, cols: COLS, family });
    row.samples++;
    const puzzle = { rows: ROWS, cols: COLS, ...cluesFor(pattern.cells, ROWS, COLS) };
    const base = propagate(puzzle);
    if (!base.contradiction && base.solved) {
      row.baselineSolved++;
      continue;
    }
    row.baselineUnknownAvg += base.unknown;

    if (row.examples.length < 3) {
      row.examples.push({ patternIndex: i, unknown: base.unknown, fillRatio: pattern.fillRatio });
    }

    for (const budget of BUDGETS) {
      const r = refute(puzzle, { maxBacktracks: budget, maxMs: MAX_MS });
      if (r.timedOut) row.timedOut[budget]++;
      if (r.ambiguous) row.ambiguous[budget]++;
      if (!r.solved) continue;
      row.rescued[budget]++;
      row.backtracksAvg[budget] += r.backtracks;

      const sameAsPattern = r.cells.every((v, idx) => (v === 1) === (pattern.cells[idx] === 1));
      const uniq = sameAsPattern ? countSolutions(puzzle, { limit: 2, nodeCap: 20000 }) : null;
      if (sameAsPattern && uniq && uniq.count === 1) row.uniqueAndMatched[budget]++;
      const tier = metrics(puzzle, { rows: ROWS, cols: COLS, cells: r.cells });
      const t = tierOf(tier.rounds);
      row.tiersOfRescued[t] = (row.tiersOfRescued[t] || 0) + 1;
    }
  }
  for (const budget of BUDGETS) {
    const n = row.rescued[budget];
    row.backtracksAvg[budget] = n ? Number((row.backtracksAvg[budget] / n).toFixed(2)) : 0;
  }
  row.baselineUnknownAvg = row.samples - row.baselineSolved ? Number((row.baselineUnknownAvg / (row.samples - row.baselineSolved)).toFixed(2)) : 0;
  families.push(row);
}

function tierOf(rounds) {
  if (rounds <= 3) return 'D1';
  if (rounds <= 5) return 'D2';
  if (rounds <= 8) return 'D3';
  if (rounds <= 12) return 'D4';
  return 'D5';
}

const totals = {
  samples: families.reduce((s, f) => s + f.samples, 0),
  baselineSolved: families.reduce((s, f) => s + f.baselineSolved, 0),
  rescued: Object.fromEntries(BUDGETS.map((b) => [b, families.reduce((s, f) => s + f.rescued[b], 0)])),
  uniqueAndMatched: Object.fromEntries(BUDGETS.map((b) => [b, families.reduce((s, f) => s + f.uniqueAndMatched[b], 0)])),
};

const out = {
  generatedAt: new Date().toISOString(),
  config: { rows: ROWS, cols: COLS, samplePerFamily: SAMPLE_PER_FAMILY, budgets: BUDGETS, maxMsPerTrial: MAX_MS },
  totals,
  families,
};
fs.mkdirSync(path.join(ROOT, 'docs'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'docs', '实验-有界反证-2026-12-02.json'), JSON.stringify(out, null, 2), 'utf8');

const lines = [];
lines.push('| 族 | 采样 | 基线可解 | 剩余 UNKNOWN 均值 | 救援@0 | 救援@5 | 救援@20 | 唯一且合目标@20 | 平均反证@20 |');
lines.push('|---|---|---|---|---|---|---|---|---|');
for (const f of families) {
  const pctF = (n) => `${n}（${f.samples ? ((n / f.samples) * 100).toFixed(1) : '0.0'}%）`;
  lines.push(
    `| ${f.label} \`${f.family}\` | ${f.samples} | ${pctF(f.baselineSolved)} | ${f.baselineUnknownAvg} | ${f.rescued[0]} | ${f.rescued[5]} | ${f.rescued[20]} | ${f.uniqueAndMatched[20]} | ${f.backtracksAvg[20]} |`,
  );
}
lines.push(
  `| **合计** | ${totals.samples} | ${totals.baselineSolved} | — | ${totals.rescued[0]} | ${totals.rescued[5]} | ${totals.rescued[20]} | ${totals.uniqueAndMatched[20]} | — |`,
);
console.log(lines.join('\n'));
console.log(JSON.stringify({ totals, outFile: 'docs/实验-有界反证-2026-12-02.json' }));
