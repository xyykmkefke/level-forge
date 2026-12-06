#!/usr/bin/env node
// 修正包内关卡编号前缀：把不属于本包的 level_id 重新编成 <prefix>-NNN，保持原顺序，避开已占号。
// 用法：node tools/renumber-level-ids.mjs --pack-dir levels/nonogram/pack-02 --prefix nonogram-p02 [--dry]
// 只改编号，不动题面/答案/难度；改完需要重跑 rebuild-hashes、rebuild-curves、export-pack、build-pwa。
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes("--" + n) ? args[args.indexOf("--" + n) + 1] : d);
const PACK_DIR = path.join(ROOT, String(opt("pack-dir", "")));
const PREFIX = String(opt("prefix", ""));
const DRY = args.includes("--dry");
if (!PACK_DIR || !PREFIX) { console.error("需要 --pack-dir 与 --prefix"); process.exit(2); }

const puzzlesPath = path.join(PACK_DIR, "puzzles.json");
const manifestPath = path.join(PACK_DIR, "manifest.json");
const curvePath = path.join(PACK_DIR, "curve.csv");
const typeDir = path.basename(path.dirname(PACK_DIR));
const packName = path.basename(PACK_DIR);
const answersPath = path.join(ROOT, "answers", typeDir, packName + ".json");

const puzzles = JSON.parse(fs.readFileSync(puzzlesPath, "utf8"));
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const answers = JSON.parse(fs.readFileSync(answersPath, "utf8"));

const re = new RegExp("^" + PREFIX + "-(\\d{3,})$");
const used = new Set();
for (const lv of puzzles.levels) {
  const m = lv.level_id.match(re);
  if (m) used.add(Number(m[1]));
}

const rename = new Map();
let cursor = 1;
const skip = (n) => used.has(n);
for (const lv of puzzles.levels) {
  if (re.test(lv.level_id)) continue;
  while (skip(cursor)) cursor++;
  const nextId = PREFIX + "-" + String(cursor).padStart(3, "0");
  used.add(cursor);
  rename.set(lv.level_id, nextId);
  cursor++;
}

if (!rename.size) { console.log("所有关卡编号已符合前缀，无需修改"); process.exit(0); }

const report = { renamed: rename.size, total: puzzles.levels.length, samples: [...rename.entries()].slice(0, 5) };
if (DRY) { console.log(JSON.stringify(report, null, 2)); process.exit(0); }

for (const lv of puzzles.levels) if (rename.has(lv.level_id)) lv.level_id = rename.get(lv.level_id);
for (const lv of manifest.levels) if (rename.has(lv.level_id)) lv.level_id = rename.get(lv.level_id);

const nextAnswers = {};
for (const [id, sol] of Object.entries(answers)) nextAnswers[rename.get(id) || id] = sol;

fs.writeFileSync(puzzlesPath, JSON.stringify(puzzles, null, 2) + "\n", "utf8");
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
fs.writeFileSync(answersPath, JSON.stringify(nextAnswers) + "\n", "utf8");

if (fs.existsSync(curvePath)) {
  const lines = fs.readFileSync(curvePath, "utf8").replace(/\r\n/g, "\n").split("\n");
  const out = lines.map((line, i) => {
    if (i === 0 || !line.trim()) return line;
    const cols = line.split(",");
    if (rename.has(cols[1])) cols[1] = rename.get(cols[1]);
    return cols.join(",");
  });
  fs.writeFileSync(curvePath, out.join("\n"), "utf8");
}

console.log(JSON.stringify(report, null, 2));
