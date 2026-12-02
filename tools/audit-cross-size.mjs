// 跨尺寸相似度审计：门禁 similarity() 在指纹行列数不同时直接返回 0，
// 换尺寸（15×15 → 12×12）会把同一题材洗成 0 warn。这里把答案重采样到
// 12×12 公共网格后两两比对，只做诊断，不改门禁默认行为。
// 用法：node tools/audit-cross-size.mjs [--grid 12] [--top 20]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPack } from '../src/core/manifest.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes('--' + n) ? args[args.indexOf('--' + n) + 1] : d);
const GRID = Number(opt('grid', 12));
const TOP = Number(opt('top', 20));

function normalize(cells, rows, cols) {
  const out = new Uint8Array(GRID * GRID);
  for (let r = 0; r < GRID; r++) {
    const sr = Math.min(rows - 1, Math.floor((r + 0.5) * rows / GRID));
    for (let c = 0; c < GRID; c++) {
      const sc = Math.min(cols - 1, Math.floor((c + 0.5) * cols / GRID));
      out[r * GRID + c] = cells[sr * cols + sc];
    }
  }
  return out;
}

function similarity(a, b) {
  let same = 0;
  for (let i = 0; i < a.length; i++) if (a[i] === b[i]) same++;
  return same / a.length;
}

const levels = [];
for (const type of ['nonogram', 'nonogram-multi']) {
  const base = path.join(ROOT, 'levels', type);
  if (!fs.existsSync(base)) continue;
  for (const name of fs.readdirSync(base)) {
    if (!/^pack-\d+$/.test(name)) continue;
    const pack = readPack(path.join(base, name));
    const answerPath = path.join(ROOT, 'answers', type, name + '.json');
    if (!fs.existsSync(answerPath)) continue;
    const answers = JSON.parse(fs.readFileSync(answerPath, 'utf8'));
    for (const lv of pack.puzzles.levels) {
      const ans = answers[lv.level_id];
      if (!ans) continue;
      levels.push({
        type,
        pack: pack.manifest.pack_id,
        level_id: lv.level_id,
        rows: lv.rows,
        cols: lv.cols,
        label: lv.pattern_label || lv.pattern || '—',
        cells: ans.cells,
        grid: normalize(ans.cells, lv.rows, lv.cols),
      });
    }
  }
}

console.log(`收录 ${levels.length} 关，公共网格 ${GRID}×${GRID}`);

const pairs = [];
for (let i = 0; i < levels.length; i++) {
  for (let j = i + 1; j < levels.length; j++) {
    const a = levels[i];
    const b = levels[j];
    if (a.level_id === b.level_id) continue;
    if (a.rows === b.rows && a.cols === b.cols) continue;
    pairs.push({
      a: a.level_id,
      b: b.level_id,
      pa: a.pack,
      pb: b.pack,
      samePack: a.pack === b.pack,
      aSize: `${a.rows}x${a.cols}`,
      bSize: `${b.rows}x${b.cols}`,
      aLabel: a.label,
      bLabel: b.label,
      sim: similarity(a.grid, b.grid),
    });
  }
}

pairs.sort((x, y) => y.sim - x.sim);
const at = (t) => pairs.filter((p) => p.sim >= t).length;
const atSame = (t) => pairs.filter((p) => p.samePack && p.sim >= t).length;
const atCross = (t) => pairs.filter((p) => !p.samePack && p.sim >= t).length;
const summary = {
  levels: levels.length,
  crossSizePairs: pairs.length,
  max: pairs[0]?.sim ?? 0,
  ge090: at(0.9),
  ge085: at(0.85),
  ge080: at(0.8),
  ge075: at(0.75),
  samePack: { ge090: atSame(0.9), ge085: atSame(0.85), ge080: atSame(0.8) },
  crossPack: { ge090: atCross(0.9), ge085: atCross(0.85), ge080: atCross(0.8) },
  top: pairs.slice(0, TOP),
};

const outPath = path.join(ROOT, 'docs', '实验-跨尺寸相似度-2026-12-02.json');
fs.writeFileSync(outPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({ ...summary, top: summary.top.slice(0, 8) }, null, 2));
console.log('写出', path.relative(ROOT, outPath));
