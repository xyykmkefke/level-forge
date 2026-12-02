// 从全部关卡 manifest 重建 index/solution-hashes.json。
// 只收录未退役关卡；同一 solution_hash 出现在多个包时，按包路径排序后者覆盖前者（沿用历史口径，
// 指向最新包）。用法：
//   node tools/rebuild-hashes.mjs           # 重建并原子写入
//   node tools/rebuild-hashes.mjs --check   # 只校验，发现缺失/多余/指向不一致则退出 1
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const INDEX = path.join(ROOT, 'index', 'solution-hashes.json');
const HASH_RE = /^sha256:[0-9a-f]{64}$/;

function packDirs() {
  const levels = path.join(ROOT, 'levels');
  const out = [];
  for (const type of fs.readdirSync(levels).sort()) {
    const dir = path.join(levels, type);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const pack of fs.readdirSync(dir).sort()) {
      const manifest = path.join(dir, pack, 'manifest.json');
      if (fs.existsSync(manifest)) out.push(manifest);
    }
  }
  return out;
}

function buildIndex() {
  const entries = {};
  let manifests = 0;
  let active = 0;
  let retired = 0;
  const collisions = [];
  for (const manifestPath of packDirs()) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    manifests++;
    for (const level of manifest.levels) {
      if (level.retired) { retired++; continue; }
      const hash = level.solution_hash;
      if (!HASH_RE.test(hash || '')) {
        throw new Error(`${manifestPath} 的 ${level.level_id} solution_hash 非法：${hash}`);
      }
      active++;
      const previous = entries[hash];
      if (previous && previous.pack_id !== manifest.pack_id) {
        collisions.push(`${hash} ${previous.pack_id}/${previous.level_id} -> ${manifest.pack_id}/${level.level_id}`);
      }
      entries[hash] = { pack_id: manifest.pack_id, level_id: level.level_id };
    }
  }
  const sorted = Object.fromEntries(
    Object.keys(entries).sort().map((hash) => [hash, {
      pack_id: entries[hash].pack_id,
      level_id: entries[hash].level_id,
    }]),
  );
  return { index: sorted, stats: { manifests, active, retired, unique: Object.keys(sorted).length, collisions } };
}

function compare(expected, actual) {
  const missing = Object.keys(expected).filter((h) => !(h in actual));
  const extra = Object.keys(actual).filter((h) => !(h in expected));
  const mismatch = Object.keys(expected).filter((h) => h in actual
    && (actual[h].pack_id !== expected[h].pack_id || actual[h].level_id !== expected[h].level_id));
  return { missing, extra, mismatch };
}

const check = process.argv.includes('--check');
const { index, stats } = buildIndex();
const actual = fs.existsSync(INDEX) ? JSON.parse(fs.readFileSync(INDEX, 'utf8')) : {};
const diff = compare(index, actual);
const summary = {
  mode: check ? 'check' : 'rebuild',
  manifests: stats.manifests,
  active: stats.active,
  retired: stats.retired,
  unique: stats.unique,
  collision_count: stats.collisions.length,
  collision_sample: stats.collisions.slice(0, 3),
  index_entries: Object.keys(actual).length,
  missing: diff.missing.length,
  extra: diff.extra.length,
  mismatch: diff.mismatch.length,
};
if (diff.missing.length || diff.extra.length || diff.mismatch.length) {
  const sample = (xs) => xs.slice(0, 5).join(', ') + (xs.length > 5 ? ` …(+${xs.length - 5})` : '');
  console.log(JSON.stringify({
    ...summary,
    missing_sample: diff.missing.length ? sample(diff.missing) : undefined,
    extra_sample: diff.extra.length ? sample(diff.extra) : undefined,
    mismatch_sample: diff.mismatch.length ? sample(diff.mismatch.map((h) => `${h} ${actual[h].pack_id}/${actual[h].level_id} != ${index[h].pack_id}/${index[h].level_id}`)) : undefined,
  }, null, 2));
  if (check) process.exit(1);
} else {
  console.log(JSON.stringify(summary, null, 2));
}

if (!check) {
  fs.mkdirSync(path.dirname(INDEX), { recursive: true });
  const tmp = INDEX + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(index, null, 2) + '\n');
  fs.renameSync(tmp, INDEX);
  console.log(`已重建 ${stats.unique} 条 → index/solution-hashes.json`);
}
