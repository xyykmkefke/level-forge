// 比较两个关卡包（bundle.json 或 pack 目录），输出可审的 diff。
// 用法：node tools/diff-pack.mjs <old> <new> [--json] [--additive]
//       --additive 用于「新旧包并存」的增量发布：旧包不下线，只校验新 id 不复用、解不跨包重复。
//       node tools/diff-pack.mjs --selftest
import { readFileSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));

function loadBundle(p) {
  const abs = resolve(ROOT, p);
  const file = existsSync(abs) && abs.endsWith('.json') ? abs : join(abs, 'bundle.json');
  if (!existsSync(file)) throw new Error(`找不到 bundle：${file}`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

function keyed(bundle) {
  const map = new Map();
  for (const lv of bundle.levels) map.set(lv.level_id, lv);
  return map;
}

function diff(oldB, newB, { additive = false } = {}) {
  const a = keyed(oldB);
  const b = keyed(newB);
  const retiredIds = new Set((newB.retired || []).map((r) => r.level_id));
  const added = [];
  const removed = [];
  const retired = [];
  const changed = [];
  for (const id of b.keys()) if (!a.has(id)) added.push(id);
  for (const id of a.keys()) {
    if (b.has(id)) continue;
    if (retiredIds.has(id)) retired.push(id);
    else removed.push(id);
  }
  for (const [id, lv] of b) {
    const prev = a.get(id);
    if (!prev) continue;
    const fields = {};
    if (prev.solution_hash !== lv.solution_hash) fields.solution_hash = { from: prev.solution_hash, to: lv.solution_hash };
    if (prev.difficulty_tier !== lv.difficulty_tier) fields.difficulty_tier = { from: prev.difficulty_tier, to: lv.difficulty_tier };
    if (JSON.stringify(prev.metrics) !== JSON.stringify(lv.metrics)) fields.metrics = { from: prev.metrics, to: lv.metrics };
    if (Object.keys(fields).length) changed.push({ level_id: id, fields });
  }
  const gate = { from: oldB.gate, to: newB.gate };
  // 发布规则：level_id 一旦发布不得复用；删除必须标 retired，而不是直接消失
  const violations = [];
  for (const c of changed) {
    if (c.fields.solution_hash) violations.push(`${c.level_id}: 同一 level_id 的解哈希变了（不允许原地换题）`);
  }
  if (additive) {
    // 增量发布：旧包仍然在线，旧关卡「不在新包里」不是删除。
    const shared = [...b.keys()].filter((id) => a.has(id));
    for (const id of shared) violations.push(`${id}: 新包复用了旧包已发布的 level_id`);
    const oldHashes = new Map([...a.values()].map((lv) => [lv.solution_hash, lv.level_id]));
    for (const id of added) {
      const lv = b.get(id);
      const dup = oldHashes.get(lv.solution_hash);
      if (dup) violations.push(`${id}: 解与旧包 ${dup} 重复（跨包抄题）`);
    }
    return { pack: { from: oldB.pack_id, to: newB.pack_id }, additive: true, count: { from: oldB.levels.length, to: newB.levels.length }, added, retired, removed: [], keptOld: a.size, sharedIds: shared.length, changed, gate, violations };
  }
  for (const id of removed) violations.push(`${id}: 关卡从包里消失（应先标 retired 再移出）`);
  return { pack: { from: oldB.pack_id, to: newB.pack_id }, additive: false, count: { from: oldB.levels.length, to: newB.levels.length }, added, retired, removed, changed, gate, violations };
}

const args = process.argv.slice(2);
if (args.includes('--selftest')) {
  const base = loadBundle('dist/nonogram-pack-01');
  const mutated = JSON.parse(JSON.stringify(base));
  mutated.levels[0].difficulty_tier = 'D2';
  mutated.levels[1].solution_hash = 'sha256:deadbeef';
  mutated.levels.splice(2, 1);
  const d = diff(base, mutated);
  const addClean = {
    pack_id: 'nonogram-pack-additive-demo',
    levels: [{ ...base.levels[0], level_id: 'nonogram-p01-901', solution_hash: 'sha256:fresh' }],
    gate: base.gate,
  };
  const addDup = {
    pack_id: 'nonogram-pack-additive-demo',
    levels: [addClean.levels[0], { ...base.levels[1] }],
    gate: base.gate,
  };
  const dAddOk = diff(base, addClean, { additive: true });
  const dAddDup = diff(base, addDup, { additive: true });
  const ok =
    d.changed.length === 2 && d.removed.length === 1 && d.violations.length === 2 && d.added.length === 0 &&
    dAddOk.violations.length === 0 && dAddOk.added.length === 1 && dAddOk.removed.length === 0 &&
    dAddDup.violations.length === 1;
  console.log(JSON.stringify({ selftest: ok ? 'PASS' : 'FAIL', changed: d.changed.length, removed: d.removed.length, violations: d.violations.length, additiveViolations: dAddDup.violations.length }, null, 2));
  process.exit(ok ? 0 : 1);
}

const [oldP, newP] = args.filter((a) => !a.startsWith('--'));
if (!oldP || !newP) {
  console.error('用法: node tools/diff-pack.mjs <old> <new> [--json] [--additive]');
  process.exit(2);
}
const d = diff(loadBundle(oldP), loadBundle(newP), { additive: args.includes('--additive') });
if (args.includes('--json')) {
  console.log(JSON.stringify(d, null, 2));
} else {
  console.log(`diff ${d.pack.from} → ${d.pack.to}${d.additive ? '（增量发布）' : ''}`);
  console.log(`  关卡数：${d.count.from} → ${d.count.to}`);
  console.log(`  新增 ${d.added.length}：${d.added.join(', ') || '—'}`);
  console.log(`  退役 ${d.retired.length}：${d.retired.join(', ') || '—'}`);
  console.log(`  移除 ${d.removed.length}：${d.removed.join(', ') || '—'}`);
  if (d.additive) console.log(`  旧包保留 ${d.keptOld} 关；复用旧 id ${d.sharedIds} 个`);
  console.log(`  变更 ${d.changed.length}：`);
  for (const c of d.changed) console.log(`    ${c.level_id} ${Object.keys(c.fields).join(' / ')}`);
  console.log(`  门禁：${JSON.stringify(d.gate.from)} → ${JSON.stringify(d.gate.to)}`);
  console.log(`  规则违规 ${d.violations.length}：${d.violations.length ? '' : '—'}`);
  for (const v of d.violations) console.log(`    ${v}`);
}
process.exit(d.violations.length ? 1 : 0);
