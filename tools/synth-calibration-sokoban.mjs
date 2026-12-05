// 校准判据的合成分布干跑：不依赖真人，先证明 analyze-calibration-sokoban 的判据
// 既能「通过」一个同向的时长模型，也能「拒绝」一个在 25 推处塌陷的模型。
// 用法：node tools/synth-calibration-sokoban.mjs --model rise --out reports/synth-rise
//       node tools/synth-calibration-sokoban.mjs --model flat --out reports/synth-flat
// 输出 CSV 的列与 app/calibrate-sokoban.html 导出一致，可直接喂给分析工具。
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const model = opt('model', 'rise');
const outDir = path.resolve(opt('out', path.join('reports', 'synth-' + model)));
const participants = Number(opt('participants', 6));
const seed0 = Number(opt('seed', 1));

// 量表与 build-calibrate-sokoban.mjs 一致：20/23/25/28/31/34/37 各 2 关
const PUSHES = [20, 20, 23, 23, 25, 25, 28, 28, 31, 31, 34, 34, 37, 37];
const tierOf = (p) => (p <= 8 ? 'D1' : p <= 14 ? 'D2' : p <= 24 ? 'D3' : p <= 40 ? 'D4' : 'D5');

// 合成时长模型：基线 42 秒，每多 1 推乘 1.16（rise）；flat 模型在 ≥25 推处把增速压平，
// 模拟「D4 下沿其实不比 D3 顶难」这种判据必须拒绝的情形。
function expectedSeconds(pushes) {
  const base = 42 * Math.pow(1.16, pushes - 20);
  if (model === 'flat' && pushes >= 25) {
    const at25 = 42 * Math.pow(1.16, 5);
    return at25 * Math.pow(1.02, pushes - 25);
  }
  return base;
}
// 放弃概率：越深越容易放弃；flat 模型在 34+ 也一样难，故只按推数给基础概率
const giveupRate = (pushes) => Math.min(0.55, Math.max(0, (pushes - 28) * 0.06));

let seed = seed0;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};
const gauss = () => {
  let u = 0, v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

const header = ['participant', 'order_index', 'order_mode', 'level_id', 'pack', 'tier', 'pushes_best', 'seconds', 'moves', 'pushes', 'undos', 'resets', 'result'];
fs.mkdirSync(outDir, { recursive: true });
for (let pi = 0; pi < participants; pi++) {
  const participant = 'synth' + String(pi + 1).padStart(2, '0');
  const lines = [header.join(',')];
  PUSHES.forEach((p, idx) => {
    const id = `sokoban-synth-${String(idx + 1).padStart(3, '0')}`;
    const base = expectedSeconds(p);
    const secs = Math.max(5, base * Math.exp(gauss() * 0.28));
    const giveup = rand() < giveupRate(p);
    const seconds = Math.round(secs);
    const best = p;
    const pushes = giveup ? Math.max(1, Math.round(p * (0.35 + rand() * 0.3))) : p;
    const moves = giveup
      ? Math.round(pushes * (2.6 + rand() * 1.4))
      : Math.round(p * (1.9 + rand() * 0.9));
    lines.push([
      participant, idx, 'fixed', id, 'synth-pack', tierOf(p), best, seconds,
      moves, pushes, Math.round(moves * 0.35), Math.round(moves * 0.12),
      giveup ? 'giveup' : 'pass',
    ].join(','));
  });
  fs.writeFileSync(path.join(outDir, `${participant}.csv`), lines.join('\n') + '\n', 'utf8');
}
console.log(`模型 ${model}：${participants} 人 × ${PUSHES.length} 关 → ${outDir}`);
