// 生成单文件数织 PWA：内联题面与答案（私有 dogfood，不进发布包）。
// --multi 生成 B 口径多解版：不带答案，按线索校验通关。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MULTI = process.argv.includes('--multi');
const FULL = process.argv.includes('--full');
const TYPE_DIR = MULTI ? 'nonogram-multi' : 'nonogram';

function samplePack(packDir, answerPath, multi = false) {
  const puzzles = JSON.parse(fs.readFileSync(packDir, 'utf8'));
  const answers = multi ? null : JSON.parse(fs.readFileSync(answerPath, 'utf8'));
  const picked = [];
  const byTier = { D1: [], D2: [], D3: [], D4: [], D5: [] };
  for (const lv of puzzles.levels) {
    const ans = multi ? null : answers[lv.level_id];
    if (!multi && !ans) continue;
    (byTier[lv.difficulty_tier] || byTier.D1).push({ ...lv, answer: ans ? ans.cells : null, solution_count: lv.solution_count ?? null });
  }
  if (multi) {
    picked.push(...byTier.D1, ...(byTier.D2 || []));
  } else if (FULL) {
    // 全量：发布面有多少关就收多少关，不再抽样。数织页此前每包只收 20 关样板，
    // 与多解页（86/86）、推箱子页（972/972）口径不一致，发布面 200 关有 160 关点不到。
    for (const lv of puzzles.levels) {
      const ans = answers[lv.level_id];
      if (ans) picked.push({ ...lv, answer: ans.cells, solution_count: lv.solution_count ?? null });
    }
  }
  // 抽样样板：D1 取 10 关、D2 取 10 关，按关卡序号排
  if (!multi && !FULL) {
  for (const tier of ['D1', 'D2']) {
    const bucket = byTier[tier] || [];
    const step = Math.max(1, Math.floor(bucket.length / 10));
    for (let i = 0; i < bucket.length && picked.filter((x) => x.difficulty_tier === tier).length < 10; i += step) {
      picked.push(bucket[i]);
    }
  }
  }
  picked.sort((a, b) => a.index - b.index);
  // 抽样时 D2 只有 8 关，凑不满 20 用 D1 补齐
  if (!multi && !FULL && picked.length < 20) {
    for (const lv of puzzles.levels) {
      if (picked.length >= 20) break;
      if (picked.some((p) => p.level_id === lv.level_id)) continue;
      const ans = answers[lv.level_id];
      if (ans) picked.push({ ...lv, answer: ans.cells, solution_count: lv.solution_count ?? null });
    }
    picked.sort((a, b) => a.index - b.index);
  }
  let gate = null;
  try {
    const report = JSON.parse(fs.readFileSync(path.join(path.dirname(packDir), 'report.json'), 'utf8'));
    const s = report.summary || {};
    gate = { pass: s.passed !== false && (s.block || 0) === 0, block: s.block || 0, warn: s.warn || 0, info: s.info || 0 };
  } catch { gate = null; }
  const tiers = {};
  for (const lv of puzzles.levels) tiers[lv.difficulty_tier] = (tiers[lv.difficulty_tier] || 0) + 1;
  return {
    pack_id: puzzles.pack_id,
    solver_version: puzzles.solver_version,
    ruleset_hash: puzzles.ruleset_hash,
    total_count: puzzles.level_count,
    gate,
    tiers,
    levels: picked,
  };
}

// 只收 registry 里 status=release 的包：数织发布面与多解页都只认 release。
// 这样「演练包」不会因为目录还在就被顺手打进发布 PWA；多解包按 registry 的 group 在页面上分组。
const registry = JSON.parse(fs.readFileSync(path.join(ROOT, 'levels', 'registry.json'), 'utf8'));
const WANT_STATUS = 'release';
const regOf = new Map(registry.packs.map((e) => [`${e.type}/${path.basename(e.path)}`, e]));
const packs = [];
for (const name of fs.readdirSync(path.join(ROOT, 'levels', TYPE_DIR))) {
  if (!/^pack-\d+$/.test(name)) continue;
  const entry = regOf.get(`${TYPE_DIR}/${name}`);
  const status = entry ? entry.status : undefined;
  if (status !== WANT_STATUS) { console.error(`跳过 ${TYPE_DIR}/${name}：status=${status || '未登记'}，本页只收 ${WANT_STATUS}`); continue; }
  const packDir = path.join(ROOT, 'levels', TYPE_DIR, name, 'puzzles.json');
  const answerPath = path.join(ROOT, 'answers', TYPE_DIR, name + '.json');
  if (!fs.existsSync(packDir)) continue;
  if (!MULTI && !fs.existsSync(answerPath)) continue;
  packs.push({ ...samplePack(packDir, answerPath, MULTI), group: entry.group || null });
}
if (!packs.length) throw new Error('没有可用的数织关卡包');

const data = { packs, multi: MULTI };

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="theme-color" content="#12141a" />
<meta name="apple-mobile-web-app-capable" content="yes" />
<title>${MULTI ? '数织 · 多解样板' : '数织 · level-forge 样板'}</title>
<style>
  :root {
    --bg: #12141a;
    --panel: #1b1e27;
    --line: #2c3140;
    --ink: #e8ecf4;
    --dim: #8b93a7;
    --accent: #6ea8fe;
    --filled: #dce6ff;
    --wrong: #ff6b81;
    --mark: #7d879c;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.5 -apple-system, "Segoe UI", "Noto Sans SC", sans-serif; }
  body { padding: 20px 16px 40px; }
  .wrap { max-width: 880px; margin: 0 auto; }
  header { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
  h1 { font-size: 20px; margin: 0; letter-spacing: .5px; }
  .sub { color: var(--dim); font-size: 12px; }
  .bar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; margin: 14px 0; }
  .chip { border: 1px solid var(--line); background: var(--panel); border-radius: 999px; padding: 3px 10px; font-size: 12px; color: var(--dim); }
  select { background: transparent; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 2px 6px; font-size: 12px; }
  .chip b { color: var(--ink); font-weight: 600; }
  button { font: inherit; color: var(--ink); background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 7px 12px; cursor: pointer; }
  button:hover { border-color: #3d4557; }
  button.on { border-color: var(--accent); color: #dfe9ff; box-shadow: 0 0 0 1px rgba(110,168,254,.25) inset; }
  button.ghost { background: transparent; }
  .stage { display: grid; grid-template-columns: 66px max-content; grid-template-rows: 86px max-content; gap: 6px 8px; align-items: start; justify-items: start; margin-top: 6px; }
  .spacer { }
  .colstrip { display: grid; grid-template-columns: repeat(var(--cols), 28px); gap: 0; }
  .colclue { width: 28px; height: 86px; display: flex; flex-direction: column; align-items: center; justify-content: flex-end; gap: 1px; color: var(--dim); font-size: 12px; line-height: 1.1; }
  .rowstrip { display: grid; grid-template-rows: repeat(var(--rows), 28px); gap: 0; width: 66px; }
  .rowclue { display: flex; align-items: center; justify-content: flex-end; gap: 5px; color: var(--dim); font-size: 12px; padding-right: 4px; }
  .board { display: grid; grid-template-columns: repeat(var(--cols), 26px); grid-template-rows: repeat(var(--rows), 26px); gap: 2px; }
  .cell { background: #232836; border: 1px solid #1a1e28; border-radius: 3px; cursor: pointer; position: relative; }
  .cell:hover { outline: 1px solid #3b4557; }
  .cell.filled { background: var(--filled); }
  .cell.marked::after { content: "×"; position: absolute; inset: 0; display: grid; place-items: center; color: var(--mark); font-size: 13px; }
  .cell.wrong { background: var(--wrong); }
  .cell.hint { outline: 2px solid var(--accent); }
  .toast { margin-top: 14px; min-height: 24px; font-size: 13px; color: var(--dim); }
  .done { border: 1px solid #2f5f43; background: #14251b; color: #a9f0c3; border-radius: 10px; padding: 10px 12px; margin-top: 12px; display: none; }
  footer { margin-top: 26px; color: var(--dim); font-size: 12px; line-height: 1.7; }
  kbd { border: 1px solid var(--line); border-radius: 5px; padding: 0 5px; font-size: 12px; }
  @media (max-width: 720px) {
    .stage { grid-template-columns: 46px max-content; grid-template-rows: 70px max-content; gap: 4px 4px; }
    .colstrip { grid-template-columns: repeat(var(--cols), 20px); }
    .colclue { width: 20px; height: 70px; font-size: 11px; }
    .rowstrip { grid-template-rows: repeat(var(--rows), 20px); width: 46px; }
    .rowclue { font-size: 11px; gap: 3px; padding-right: 2px; }
    .board { grid-template-columns: repeat(var(--cols), 18px); grid-template-rows: repeat(var(--rows), 18px); gap: 2px; }
    .cell.marked::after { font-size: 10px; }
  }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>${MULTI ? '数织 · 多解样板（B 口径）' : '数织 · level-forge 样板'}</h1>
    <span class="sub" id="meta"></span>
  </header>

  <div class="bar">
    <span class="chip">关卡集 <select id="packsel"></select></span>
    <span class="chip" id="gate">—</span>
  </div>

  <div class="bar">
    <button id="prev" class="ghost">← 上一关</button>
    <span class="chip">第 <b id="lvidx">1</b> / <b id="lvtot">20</b> 关</span>
    <span class="chip" id="lvname">—</span>
    <span class="chip">难度 <b id="lvtier">—</b></span>
    <span class="chip" id="lvpattern">—</span>
    <span class="chip" id="lvmulti" style="display:none">—</span>
    <button id="next" class="ghost">下一关 →</button>
  </div>

  <div class="bar">
    <button id="modeFill" class="on">填格</button>
    <button id="modeMark">标空</button>
    <button id="check">检查</button>
    <button id="reset" class="ghost">清空</button>
    <span class="chip">已填 <b id="filledCount">0</b> 格 · 用时 <b id="timer">00:00</b></span>
  </div>

  <div class="stage">
    <div class="spacer"></div>
    <div class="colstrip" id="colClues"></div>
    <div class="rowstrip" id="rowClues"></div>
    <div class="board" id="board"></div>
  </div>

  <div class="done" id="done"></div>
  <div class="toast" id="toast">左键填格，右键标空；也可用下方按钮切换模式。</div>

  <footer>
    数据来自 <code>levels/${TYPE_DIR}/&lt;pack&gt;</code>（${MULTI ? '全量收录，多解按线索校验，仅私有 dogfood' : FULL ? '全量收录（与发布面一致），含答案，仅私有 dogfood' : '每包抽样 20 关，含答案，仅私有 dogfood'}）；求解器 <span id="solver"></span>。<br />
    ${MULTI ? '多解题：任意满足行/列线索的填法都算通关，界面上会显示该关解数。' : ''}
    单文件、零外部请求；安装到桌面需要托管在 http(s) 下（file:// 不能注册 Service Worker）。
  </footer>
</div>

<script>
const DATA = ${JSON.stringify(data)};
const S = { pack: 0, idx: 0, cells: [], marks: [], mode: 'fill', startedAt: 0, timerId: null, wrong: new Set() };

const $ = (id) => document.getElementById(id);
const P = () => DATA.packs[S.pack];
const lv = () => P().levels[S.idx];

function savedKey(i) { return 'nono:' + P().pack_id + ':' + P().levels[i].level_id; }

function loadLevel(i) {
  S.idx = i;
  const level = P().levels[i];
  S.cells = new Array(level.rows * level.cols).fill(0);
  S.marks = new Array(level.rows * level.cols).fill(0);
  S.wrong = new Set();
  const saved = localStorage.getItem(savedKey(i));
  if (saved) {
    try {
      const p = JSON.parse(saved);
      if (p.cells && p.cells.length === S.cells.length) S.cells = p.cells;
      if (p.marks && p.marks.length === S.marks.length) S.marks = p.marks;
    } catch {}
  }
  S.startedAt = Date.now();
  $('lvidx').textContent = String(i + 1);
  $('lvtot').textContent = String(P().levels.length);
  $('lvname').textContent = level.level_id;
  $('lvtier').textContent = level.difficulty_tier;
  $('lvpattern').textContent = level.pattern_label || level.pattern || '—';
  if (DATA.multi) {
    $('lvmulti').style.display = '';
    $('lvmulti').textContent = '多解 · 解数 ' + (level.solution_count || '?');
    $('toast').textContent = '多解题：填出任意满足行/列线索的盘面即通关，不要求和预设图案完全一致。';
  }
  $('done').style.display = 'none';
  if (!DATA.multi) $('toast').textContent = '左键填格，右键标空；也可用下方按钮切换模式。';
  render();
  startTimer();
}

function startTimer() {
  if (S.timerId) clearInterval(S.timerId);
  const tick = () => {
    const s = Math.floor((Date.now() - S.startedAt) / 1000);
    $('timer').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
  };
  tick();
  S.timerId = setInterval(tick, 1000);
}

function render() {
  const level = lv();
  const board = $('board');
  board.style.setProperty('--cols', level.cols);
  board.style.setProperty('--rows', level.rows);
  const clues = $('colClues');
  clues.style.setProperty('--cols', level.cols);
  clues.innerHTML = '';
  level.col_clues.forEach((cl) => {
    const d = document.createElement('div');
    d.className = 'colclue';
    d.innerHTML = cl.map((n) => '<span>' + n + '</span>').join('');
    clues.appendChild(d);
  });
  const rows = $('rowClues');
  rows.style.setProperty('--rows', level.rows);
  rows.innerHTML = '';
  level.row_clues.forEach((cl, r) => {
    const d = document.createElement('div');
    d.className = 'rowclue';
    d.style.gridRow = String(r + 1);
    d.innerHTML = cl.map((n) => '<span>' + n + '</span>').join('');
    rows.appendChild(d);
  });
  board.innerHTML = '';
  for (let p = 0; p < level.rows * level.cols; p++) {
    const cell = document.createElement('div');
    cell.className = 'cell';
    cell.dataset.p = String(p);
    paint(cell, p);
    board.appendChild(cell);
  }
  updateCount();
}

function paint(cell, p) {
  cell.classList.toggle('filled', S.cells[p] === 1);
  cell.classList.toggle('marked', S.marks[p] === 1 && S.cells[p] !== 1);
  cell.classList.toggle('wrong', S.wrong.has(p));
}

function updateCount() {
  let n = 0;
  for (const v of S.cells) if (v === 1) n++;
  $('filledCount').textContent = String(n);
}

function persist() {
  localStorage.setItem(savedKey(S.idx), JSON.stringify({ cells: S.cells, marks: S.marks }));
}

function toggle(p, eraseMode) {
  if (eraseMode === 'mark') {
    S.marks[p] = S.marks[p] === 1 ? 0 : 1;
    if (S.marks[p]) S.cells[p] = 0;
  } else {
    S.cells[p] = S.cells[p] === 1 ? 0 : 1;
    if (S.cells[p]) S.marks[p] = 0;
  }
  S.wrong.delete(p);
  const cell = $('board').querySelector('[data-p="' + p + '"]');
  if (cell) paint(cell, p);
  updateCount();
  persist();
}

$('board').addEventListener('contextmenu', (e) => e.preventDefault());
let dragging = null;
$('board').addEventListener('pointerdown', (e) => {
  const t = e.target.closest('.cell');
  if (!t) return;
  e.preventDefault();
  dragging = S.mode === 'mark' || e.button === 2 ? 'mark' : 'fill';
  toggle(Number(t.dataset.p), dragging);
});
$('board').addEventListener('pointerover', (e) => {
  if (!dragging) return;
  const t = e.target.closest('.cell');
  if (!t) return;
  const p = Number(t.dataset.p);
  if (dragging === 'mark' ? S.marks[p] === 1 : S.cells[p] === 1) return;
  toggle(p, dragging);
});
window.addEventListener('pointerup', () => { dragging = null; });

function runsOf(values) {
  const runs = [];
  let n = 0;
  for (const v of values) {
    if (v === 1) n++;
    else if (n) { runs.push(n); n = 0; }
  }
  if (n) runs.push(n);
  return runs;
}

function checkMulti(level) {
  const badRows = [];
  const badCols = [];
  for (let r = 0; r < level.rows; r++) {
    const got = runsOf(S.cells.slice(r * level.cols, (r + 1) * level.cols));
    const want = level.row_clues[r];
    if (got.join(',') !== want.join(',')) badRows.push(r + 1);
  }
  for (let c = 0; c < level.cols; c++) {
    const col = [];
    for (let r = 0; r < level.rows; r++) col.push(S.cells[r * level.cols + c]);
    const got = runsOf(col);
    const want = level.col_clues[c];
    if (got.join(',') !== want.join(',')) badCols.push(c + 1);
  }
  if (!badRows.length && !badCols.length) {
    const secs = Math.floor((Date.now() - S.startedAt) / 1000);
    $('toast').textContent = '';
    $('done').style.display = 'block';
    $('done').textContent = '通关 ' + level.level_id + '（多解 · 解数 ' + (level.solution_count || '?') + '），用时 '
      + Math.floor(secs / 60) + ' 分 ' + (secs % 60) + ' 秒。填法满足全部线索。';
    return;
  }
  $('done').style.display = 'none';
  const parts = [];
  if (badRows.length) parts.push('行 ' + badRows.slice(0, 6).join('、') + (badRows.length > 6 ? '…' : ''));
  if (badCols.length) parts.push('列 ' + badCols.slice(0, 6).join('、') + (badCols.length > 6 ? '…' : ''));
  $('toast').innerHTML = '<span style="color:var(--wrong)">线索不符</span>：' + parts.join('；') + '（共 ' + badRows.length + ' 行 / ' + badCols.length + ' 列）';
}

function check() {
  const level = lv();
  if (DATA.multi) { checkMulti(level); return; }
  S.wrong = new Set();
  let wrong = 0;
  let over = 0;
  for (let p = 0; p < S.cells.length; p++) {
    const want = level.answer[p] === 1;
    const got = S.cells[p] === 1;
    if (want && !got) over++;
    if (!want && got) { wrong++; S.wrong.add(p); }
  }
  $('board').querySelectorAll('.cell').forEach((cell) => paint(cell, Number(cell.dataset.p)));
  if (wrong || over) {
    $('toast').innerHTML = '<span style="color:var(--wrong)">红格 ' + wrong + ' 处填错了</span>，另有 <b>' + over + '</b> 格该填没填。';
    $('done').style.display = 'none';
  } else {
    const secs = Math.floor((Date.now() - S.startedAt) / 1000);
    $('toast').textContent = '';
    $('done').style.display = 'block';
    $('done').textContent = '完成 ' + level.level_id + '（' + level.difficulty_tier + '），用时 ' + Math.floor(secs / 60) + ' 分 ' + (secs % 60) + ' 秒。';
  }
}

$('check').addEventListener('click', check);
$('reset').addEventListener('click', () => {
  S.cells = new Array(lv().rows * lv().cols).fill(0);
  S.marks = new Array(lv().rows * lv().cols).fill(0);
  S.wrong = new Set();
  S.startedAt = Date.now();
  persist();
  render();
  $('toast').textContent = '已清空本关。';
});
$('prev').addEventListener('click', () => loadLevel((S.idx + P().levels.length - 1) % P().levels.length));
$('next').addEventListener('click', () => loadLevel((S.idx + 1) % P().levels.length));
$('modeFill').addEventListener('click', () => setMode('fill'));
$('modeMark').addEventListener('click', () => setMode('mark'));
function setMode(m) {
  S.mode = m;
  $('modeFill').classList.toggle('on', m === 'fill');
  $('modeMark').classList.toggle('on', m === 'mark');
}

function refreshPackMeta() {
  const p = P();
  $('meta').textContent = p.pack_id + ' · 收录 ' + p.levels.length + '/' + p.total_count + ' 关 · ruleset ' + p.ruleset_hash.slice(0, 14) + '…';
  $('solver').textContent = p.solver_version;
  const gate = p.gate;
  $('gate').textContent = gate
    ? '包校验 ' + (gate.pass ? 'PASS' : 'FAIL') + ' · block ' + gate.block + ' / warn ' + gate.warn + ' / info ' + gate.info
    : '包校验 无报告';
  $('gate').style.color = gate && !gate.pass ? 'var(--wrong)' : '';
}

function initPacks() {
  const sel = $('packsel');
  sel.innerHTML = '';
  // 多解页按 registry 的 group 分组：常规密度与高解数密度分成两个 optgroup，
  // 选项文字也带上分组后缀，这样收起状态下也能看出当前包属于哪一组。
  const GROUP_LABEL = { 'multi-standard': '常规密度', 'multi-dense': '高解数密度' };
  const option = (p, i) => {
    const o = document.createElement('option');
    o.value = String(i);
    const suffix = p.group ? ' · ' + (GROUP_LABEL[p.group] || p.group) : '';
    o.textContent = p.pack_id + '（' + p.total_count + ' 关 / 收录 ' + p.levels.length + '）' + suffix;
    return o;
  };
  let curGroup, curBucket = null;
  DATA.packs.forEach((p, i) => {
    if (p.group) {
      if (p.group !== curGroup) {
        curGroup = p.group;
        curBucket = document.createElement('optgroup');
        curBucket.label = GROUP_LABEL[p.group] || p.group;
        sel.appendChild(curBucket);
      }
      curBucket.appendChild(option(p, i));
    } else {
      curGroup = undefined; curBucket = null;
      sel.appendChild(option(p, i));
    }
  });
  sel.addEventListener('change', () => {
    S.pack = Number(sel.value);
    S.idx = 0;
    refreshPackMeta();
    loadLevel(0);
  });
}

initPacks();
refreshPackMeta();
loadLevel(0);
</script>
</body>
</html>
`;

fs.mkdirSync(path.join(ROOT, 'app'), { recursive: true });
const outFile = MULTI ? 'nonogram-multi.html' : 'nonogram.html';
fs.writeFileSync(path.join(ROOT, 'app', outFile), html, 'utf8');
console.log(JSON.stringify({ out: 'app/' + outFile, multi: MULTI, packs: packs.map((p) => ({ pack: p.pack_id, levels: p.levels.length, gate: p.gate })), bytes: Buffer.byteLength(html) }));
