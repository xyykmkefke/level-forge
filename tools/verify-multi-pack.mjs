// 多解数织复算：逐关重数解数，并确认答案自身满足线索。
// 用法：node tools/verify-multi-pack.mjs [packDir]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPack } from '../src/core/manifest.mjs';
import { countSolutions } from '../src/types/nonogram.mjs';
import { adapter, MAX_SOLUTIONS } from '../src/types/nonogram-multi.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packDir = path.resolve(ROOT, process.argv[2] || 'levels/nonogram-multi/pack-01');
const pack = readPack(packDir);
const answersPath = path.join(ROOT, 'answers', 'nonogram-multi', `pack-${String(packDir.match(/pack-(\d+)$/)?.[1] || '01')}.json`);
const answers = JSON.parse(fs.readFileSync(answersPath, 'utf8'));

const problems = [];
const rows = [];
for (const lv of pack.puzzles.levels) {
  const puzzle = adapter.unpackPuzzle(lv);
  const solution = answers[lv.level_id];
  if (!solution) { problems.push(`${lv.level_id}: 缺答案`); continue; }
  const self = adapter.propagate(puzzle, { cells: adapter.initialCells(solution) });
  const selfOk = !self.contradiction && self.solution && adapter.fingerprint(self.solution) === adapter.fingerprint(solution);
  if (!selfOk) problems.push(`${lv.level_id}: 答案不满足线索`);
  const res = countSolutions(puzzle, { limit: MAX_SOLUTIONS + 1, nodeCap: 200000 });
  if (!res.exhausted) problems.push(`${lv.level_id}: 解数超出统计上限`);
  else if (res.count < 2 || res.count > MAX_SOLUTIONS) problems.push(`${lv.level_id}: 解数 ${res.count} 越界`);
  rows.push({ id: lv.level_id, count: res.count, nodes: res.nodes, selfOk });
}
console.log(JSON.stringify({ pack: pack.manifest.pack_id, levels: rows.length, problems: problems.length, detail: problems.slice(0, 8), counts: rows.map((r) => r.count) }, null, 2));
process.exit(problems.length ? 1 : 0);
