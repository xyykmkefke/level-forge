// 导出可交付的关卡资产包：单一 bundle.json + SHA256SUMS + 可选 gate 摘要。
// 用法：node tools/export-pack.mjs levels/nonogram/pack-01 [--out dist] [--with-answers]
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const packArg = args.find((a) => !a.startsWith('--'));
if (!packArg) {
  console.error('用法: node tools/export-pack.mjs <packDir> [--out dist] [--with-answers]');
  process.exit(2);
}
const packDir = resolve(ROOT, packArg);
const outArgIdx = args.indexOf('--out');
const outRoot = resolve(ROOT, outArgIdx >= 0 ? args[outArgIdx + 1] : 'dist');
const withAnswers = args.includes('--with-answers');

const puzzles = JSON.parse(readFileSync(join(packDir, 'puzzles.json'), 'utf8'));
const manifest = JSON.parse(readFileSync(join(packDir, 'manifest.json'), 'utf8'));
const report = existsSync(join(packDir, 'report.json')) ? JSON.parse(readFileSync(join(packDir, 'report.json'), 'utf8')) : null;

// 顺序有讲究：export 会把 report 的门禁摘要写进 bundle。若先 export 再 check，bundle 里的 gate 是 null，
// 而且再补 check 也不会自动更新 bundle，只能重导。这里直接拦下，避免发布面带着「无报告」的资产包出门。
if (!report) {
  console.error(`拒绝导出：${puzzles.pack_id} 缺 report.json。请先跑 node tools/forge.mjs check ${packDir} --write`);
  process.exit(2);
}

// 答案默认不进发布包；只有显式 --with-answers 才附加，且单独标记
const packNumber = String(puzzles.pack_id).split('-').pop();
const answerPath = join(ROOT, 'answers', puzzles.type, `pack-${packNumber}.json`);
const answers = withAnswers && existsSync(answerPath) ? JSON.parse(readFileSync(answerPath, 'utf8')) : null;

const bundle = {
  schema: 'level-forge/bundle@1',
  pack_id: puzzles.pack_id,
  type: puzzles.type,
  ruleset_hash: puzzles.ruleset_hash,
  solver_version: puzzles.solver_version,
  level_count: puzzles.level_count,
  gate: report ? report.summary : null,
  manifest: {
    pack_id: manifest.pack_id,
    type: manifest.type,
    level_count: manifest.level_count,
    fields: manifest.fields || null,
  },
  levels: puzzles.levels.map((lv) => ({
    ...lv,
    metrics: (manifest.levels.find((m) => m.level_id === lv.level_id) || {}).metrics || null,
  })),
  retired: manifest.retired || [],
  ...(answers ? { answers } : {}),
};

const payload = JSON.stringify(bundle, null, 2);
const sha = createHash('sha256').update(payload).digest('hex');
const outDir = join(outRoot, puzzles.pack_id);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'bundle.json'), payload, 'utf8');
writeFileSync(join(outDir, 'SHA256SUMS'), `${sha}  bundle.json\n`, 'utf8');
writeFileSync(
  join(outDir, 'README.txt'),
  [
    `包：${puzzles.pack_id}（${puzzles.type}）`,
    `关卡数：${puzzles.level_count}`,
    `ruleset：${puzzles.ruleset_hash}`,
    `求解器：${puzzles.solver_version}`,
    `门禁：${report ? `${report.summary.passed ? 'PASS' : 'FAIL'}（block ${report.summary.block} / warn ${report.summary.warn} / info ${report.summary.info}）` : '无报告'}`,
    `bundle sha256：${sha}`,
    '',
    '文件：bundle.json（题面 + manifest metrics），SHA256SUMS（校验行），README.txt（本说明）。',
    withAnswers ? '注意：本包附带了 answers 字段，只能用于内部校验，不可公开发布。' : '本包不含答案。',
  ].join('\n'),
  'utf8',
);
console.log(
  JSON.stringify({
    out: join(outDir, 'bundle.json'),
    pack_id: puzzles.pack_id,
    levels: bundle.levels.length,
    sha256: sha,
    bytes: Buffer.byteLength(payload),
    withAnswers,
  }),
);
