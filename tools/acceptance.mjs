#!/usr/bin/env node
// 收尾验收：一条命令跑完全部「快检查」。
// 与 verify-collection（重解、分钟级）分开：acceptance 只跑秒级一致性检查，适合每次收工前跑。
// 任何一步非零退出即整体失败，并把该步输出的最后几行打出来。
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

const STEPS = [
  { name: '单测', args: ['--test', 'test/nonogram.test.mjs', 'test/sudoku.test.mjs', 'test/gate.test.mjs', 'test/sokoban.test.mjs', 'test/sokoban-templates.test.mjs', 'test/refute.test.mjs', 'test/capabilities.test.mjs'], tail: 3 },
  { name: '解哈希索引', args: ['tools/rebuild-hashes.mjs', '--check'], tail: 1 },
  { name: '曲线索引', args: ['tools/rebuild-curves.mjs', '--check'], tail: 1 },
  { name: '发布清单', args: ['tools/build-release-index.mjs', '--check'], tail: 1 },
  { name: '多解转正门槛', args: ['tools/check-multi-promotion.mjs'], tail: 1 },
  { name: '多解难度体检', args: ['tools/analyze-nonogram-multi.mjs', '--check'], tail: 1 },
  { name: '集级门禁', args: ['tools/gate-collection.mjs'], tail: 1 },
];

const results = [];
for (const step of STEPS) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, step.args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const ms = Date.now() - t0;
  const out = `${r.stdout || ''}${r.stderr || ''}`.trimEnd();
  const lines = out.split(/\r?\n/).filter((l) => l.trim());
  const tail = lines.slice(-step.tail).join(' / ');
  const ok = r.status === 0;
  results.push({ name: step.name, ok, ms, tail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${step.name}  ${ms} ms`);
  if (!ok || process.env.ACCEPTANCE_VERBOSE) console.log(`      ${tail}`);
}

const bad = results.filter((r) => !r.ok);
const total = results.reduce((s, r) => s + r.ms, 0);
console.log('');
console.log(`收尾验收：${results.length - bad.length}/${results.length} 步通过，共 ${(total / 1000).toFixed(1)} s`);
if (bad.length) {
  console.log(`失败步骤：${bad.map((r) => r.name).join('、')}`);
  process.exit(1);
}
console.log('结论：全部通过。重解级证明仍由 `npm run verify:all` 单独跑。');
