// 构建推箱子计时校准页：从已发布包里固定抽 12 关，内联题面（不含解法），
// 生成 app/calibrate-sokoban.html 与 levels/calibration/sokoban-sample-12.json。
// 用法：node tools/build-calibrate-sokoban.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');

// 分层抽样：同一规格（11×11 三箱）下沿推数 20 → 37 取 7 档，每档 2 关。
const PICKS = [
  ['sokoban-pack-02', 'sokoban-p02-044', 20, 'D3 上沿对照'],
  ['sokoban-pack-02', 'sokoban-p02-048', 23, 'D3 天花板'],
  ['sokoban-pack-03', 'sokoban-p03-001', 25, 'D4 下沿'],
  ['sokoban-pack-06', 'sokoban-p06-005', 25, 'D4 下沿'],
  ['sokoban-pack-05', 'sokoban-p05-014', 28, 'D4 中段'],
  ['sokoban-pack-08', 'sokoban-p08-010', 28, 'D4 中段'],
  ['sokoban-pack-07', 'sokoban-p07-019', 31, 'D4 中段'],
  ['sokoban-pack-03', 'sokoban-p03-045', 31, 'D4 中段'],
  ['sokoban-pack-05', 'sokoban-p05-001', 34, 'D4 上段'],
  ['sokoban-pack-06', 'sokoban-p06-029', 34, 'D4 上段'],
  ['sokoban-pack-03', 'sokoban-p03-064', 37, 'D4 天花板'],
  ['sokoban-pack-08', 'sokoban-p08-086', 37, 'D4 天花板'],
];

function loadPack(pack) {
  const dir = path.join(ROOT, 'levels', 'sokoban', pack.replace('sokoban-', ''));
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const puzzles = JSON.parse(fs.readFileSync(path.join(dir, 'puzzles.json'), 'utf8'));
  const byId = new Map(puzzles.levels.map((l) => [l.level_id, l]));
  const metrics = new Map(manifest.levels.map((l) => [l.level_id, l.metrics]));
  return { manifest, byId, metrics, dir };
}

const packs = new Map();
const levels = [];
const problems = [];

for (const [pack, id, pushes, bucket] of PICKS) {
  if (!packs.has(pack)) packs.set(pack, loadPack(pack));
  const p = packs.get(pack);
  const l = p.byId.get(id);
  const m = p.metrics.get(id);
  if (!l || !m) { problems.push(`${id} 不在 ${pack}`); continue; }
  const chars = l.map.join('');
  const boxes = (chars.match(/[$*]/g) || []).length;
  if (m.pushes !== pushes) problems.push(`${id} 推数 ${m.pushes} ≠ 抽样标的 ${pushes}`);
  if (l.rows !== 11 || l.cols !== 11) problems.push(`${id} 尺寸 ${l.rows}×${l.cols} ≠ 11×11`);
  if (boxes !== 3) problems.push(`${id} 箱数 ${boxes} ≠ 3`);
  if (l.difficulty_tier !== (pushes <= 24 ? 'D3' : 'D4')) problems.push(`${id} 分档 ${l.difficulty_tier} 与推数不符`);
  levels.push({
    level_id: id, pack, rows: l.rows, cols: l.cols, tier: l.difficulty_tier,
    pushes: m.pushes, boxes, bucket, map: l.map,
  });
}

if (problems.length) {
  console.error('抽样校验失败：\n- ' + problems.join('\n- '));
  process.exit(1);
}

const out = path.join(ROOT, 'levels', 'calibration', 'sokoban-sample-12.json');
// 已生成过就沿用原时间戳，保证 --check 可复算、diff 不因重跑而变脏。
let generatedAt = new Date().toISOString();
if (fs.existsSync(out)) {
  try { generatedAt = JSON.parse(fs.readFileSync(out, 'utf8')).generated_at || generatedAt; } catch {}
}
const sample = {
  sample: 'sokoban-d4-boundary-12',
  purpose: '校验推箱子按「最优推数」分档是否与真人解题时长单调一致（D3 上沿 vs D4 下沿 / 中段 / 上段 / 天花板）',
  generated_at: generatedAt,
  strata: ['20', '23', '25', '28', '31', '34', '37'],
  dataset: { size: '11x11', boxes: 3, tiers: { D3: 2, D4: 10 } },
  levels,
};
const json = JSON.stringify(sample, null, 2) + '\n';

const tpl = fs.readFileSync(path.join(ROOT, 'tools', 'templates', 'calibrate-sokoban.html'), 'utf8');
const data = JSON.stringify({ sample: sample.sample, levels: levels.map(({ bucket, ...rest }) => rest) });
const html = tpl.replace('/*__DATA__*/', data);
const htmlPath = path.join(ROOT, 'app', 'calibrate-sokoban.html');

if (CHECK) {
  const cur = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : '';
  const curJson = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (cur !== html || curJson !== json) {
    console.error('校准页与源数据不一致，请重跑 node tools/build-calibrate-sokoban.mjs');
    process.exit(1);
  }
  console.log('check ok：12 关抽样与 app/calibrate-sokoban.html 一致');
  process.exit(0);
}

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, json);
fs.writeFileSync(htmlPath, html);
console.log(`写入 ${path.relative(ROOT, out)}（${levels.length} 关）与 ${path.relative(ROOT, htmlPath)}（${html.length} B）`);
for (const l of levels) console.log(`  ${l.pushes} 推 · ${l.tier} · ${l.level_id}（${l.bucket}）`);
