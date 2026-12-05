#!/usr/bin/env node
// 用 manifest 重写每个包的 curve.csv（只读 manifest，不重解）。
// 推箱子包此前套用数织表头，rounds/backtracks 恒为 0；本工具把曲线换成题干真正关心的指标。
// 用法：node tools/rebuild-curves.mjs [--check]
import fs from 'node:fs';
import path from 'node:path';
import { curveCsv } from '../src/core/manifest.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const check = process.argv.includes('--check');
const changed = [];

// 只重写推箱子包：数织/数独的 first_step_ratio、clue_count 存在 puzzles.json 而非 manifest，
// 从 manifest 重写会把这些列清空（试过一次，diff 直接掉了 200 行数据，已还原）。
for (const type of ['sokoban']) {
  const base = path.join(ROOT, 'levels', type);
  if (!fs.existsSync(base)) continue;
  for (const dir of fs.readdirSync(base).sort()) {
    if (!/^pack-\d+$/.test(dir)) continue;
    const manifestPath = path.join(base, dir, 'manifest.json');
    if (!fs.existsSync(manifestPath)) continue;
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const levels = manifest.levels.map((lv) => ({
      level_id: lv.level_id,
      size: lv.size,
      tier: lv.difficulty_tier,
      metrics: lv.metrics || {},
    }));
    const text = curveCsv(levels, manifest.type || type).join('\n') + '\n';
    const curvePath = path.join(base, dir, 'curve.csv');
    const old = fs.existsSync(curvePath) ? fs.readFileSync(curvePath, 'utf8').replace(/\r\n/g, '\n') : '';
    if (old === text) continue;
    changed.push(`${manifest.pack_id}`);
    if (!check) fs.writeFileSync(curvePath, text);
  }
}

if (check) {
  if (changed.length) {
    console.error(`曲线表与 manifest 不一致：${changed.join('、')}`);
    process.exit(1);
  }
  console.log('全部曲线表与 manifest 一致');
} else {
  console.log(changed.length ? `已重写：${changed.join('、')}` : '无需改动');
}
