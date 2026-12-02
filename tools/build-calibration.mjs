// 生成多解计时校准页：12 关分层抽样，记录耗时/检查次数，导出 CSV。
// 只内联题面与线索，不含答案；通关判定按线索重算。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PICKS = [
  'nonogram-multi-p01-007', 'nonogram-multi-p01-002', 'nonogram-multi-p01-010',
  'nonogram-multi-p02-021', 'nonogram-multi-p02-013', 'nonogram-multi-p02-019', 'nonogram-multi-p02-023',
  'nonogram-multi-p03-007', 'nonogram-multi-p03-003', 'nonogram-multi-p03-017', 'nonogram-multi-p03-001', 'nonogram-multi-p03-024',
];

const levels = [];
const dirs = fs.readdirSync(path.join(ROOT, 'levels', 'nonogram-multi')).filter((d) => /^pack-/.test(d));
for (const dir of dirs) {
  const puzzles = JSON.parse(fs.readFileSync(path.join(ROOT, 'levels', 'nonogram-multi', dir, 'puzzles.json'), 'utf8'));
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'levels', 'nonogram-multi', dir, 'manifest.json'), 'utf8'));
  const metricsById = Object.fromEntries(manifest.levels.map((lv) => [lv.level_id, lv]));
  for (const lv of puzzles.levels) {
    if (!PICKS.includes(lv.level_id)) continue;
    const m = metricsById[lv.level_id];
    levels.push({
      level_id: lv.level_id,
      pack: manifest.pack_id,
      rows: lv.rows,
      cols: lv.cols,
      row_clues: lv.row_clues,
      col_clues: lv.col_clues,
      solution_count: m.metrics.solutionCount,
      tier: m.difficulty_tier,
      unknown: m.metrics.unknownAtFixpoint,
      clue_count: m.metrics.clueCount,
    });
  }
}
levels.sort((a, b) => PICKS.indexOf(a.level_id) - PICKS.indexOf(b.level_id));
if (levels.length !== PICKS.length) throw new Error(`抽样缺关：${PICKS.filter((id) => !levels.some((l) => l.level_id === id)).join(',')}`);

const DATA = { generated_at: new Date().toISOString(), levels };

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>多解计时校准 · level-forge</title>
<style>
:root{--bg:#0f1115;--panel:#171a21;--line:#2a2f3a;--ink:#e8ecf3;--dim:#8b93a3;--accent:#7aa2ff;--ok:#3ecf8e;--warn:#f5a524;--wrong:#ff6b6b;--cell:#222733;--fill:#e8ecf3}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:26px 20px 60px}
h1{font-size:22px;margin:0 0 4px;letter-spacing:.5px}
.sub{color:var(--dim);font-size:12px;margin-bottom:18px}
.row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:12px}
select,button,input{font:inherit;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:8px;padding:7px 12px;cursor:pointer}
input#pid{width:96px;cursor:text}
#pick{flex:1 1 320px;min-width:0;max-width:100%}
@media (max-width:520px){
  table.board td{width:22px;height:22px}
  .clue{width:48px;min-width:48px}
  .cluecol{font-size:9px}
}
button:hover{border-color:var(--accent)}
button.primary{border-color:var(--accent);color:#dfe8ff}
.chip{border:1px solid var(--line);border-radius:999px;padding:4px 10px;font-size:12px;color:var(--dim)}
.chip b{color:var(--ink);font-weight:600}
.timer{font-variant-numeric:tabular-nums;font-size:18px;letter-spacing:1px;min-width:86px;text-align:center;border:1px solid var(--line);border-radius:8px;padding:6px 10px;background:var(--panel)}
.boardwrap{overflow:auto;margin:18px 0 10px}
table.board{border-collapse:collapse;margin:0 auto}
table.board td{width:26px;height:26px;border:1px solid var(--line);background:var(--cell);cursor:pointer}
table.board td.f{background:var(--fill)}
table.board td.mark{background:#2f3a52}
.clue{color:var(--dim);font-size:11px;text-align:right;padding:0 7px;white-space:nowrap;width:56px;min-width:56px}
.cluecol{color:var(--dim);font-size:10px;text-align:center;vertical-align:bottom;padding:0 2px 5px;line-height:1.05}
.cluecol div{display:flex;flex-direction:column;align-items:center;gap:1px}
.toast{min-height:22px;color:var(--dim);font-size:13px;margin:6px 0 16px}
.toast.ok{color:var(--ok)}.toast.bad{color:var(--wrong)}
.log{margin-top:22px}
.log h2{font-size:15px;margin:0 0 8px;color:var(--dim);font-weight:600}
table.logtable{width:100%;border-collapse:collapse;font-size:12px}
table.logtable th,td{border-bottom:1px solid var(--line);padding:7px 8px;text-align:left;white-space:nowrap}
th{color:var(--dim);font-weight:500}
td.num{font-variant-numeric:tabular-nums}
.empty{color:var(--dim);font-size:12px}
.note{color:var(--dim);font-size:12px;margin-top:26px;line-height:1.7;overflow-wrap:anywhere}
</style>
</head>
<body>
<div class="wrap">
  <h1>多解计时校准（B 口径）</h1>
  <div class="sub">12 关分层抽样：尺寸 10/12/15 × 传播后未知格 × 解数 2/3/4/8。计时从进入关卡开始，检查或放弃时停表。顺序默认固定；加 <code>?shuffle=1&amp;seed=101</code> 可换成该参与者的随机顺序。</div>
  <div class="row">
    <label for="pid" class="chip">参与者代号</label>
    <input id="pid" value="p01" maxlength="12" title="参与者代号，写进 CSV">
    <select id="pick"></select>
    <span class="chip">尺寸 <b id="size">—</b></span>
    <span class="chip">解数 <b id="sol">—</b></span>
    <span class="chip">未知格 <b id="unk">—</b></span>
    <span class="chip">提示 <b id="clues">—</b></span>
    <span class="chip">顺序 <b id="mode">固定</b></span>
    <span class="timer" id="timer">00:00.0</span>
  </div>
  <div class="row">
    <button id="check" class="primary">检查</button>
    <button id="next">下一关 →</button>
    <button id="reset">重置本关</button>
    <button id="giveup">放弃并记录</button>
    <button id="export">导出 CSV</button>
    <button id="clear">清空记录</button>
  </div>
  <div class="boardwrap"><table class="board" id="board"></table></div>
  <div class="toast" id="toast">从进入关卡起自动计时；填完后点「检查」，线索全对才记为通过。</div>

  <div class="log">
    <h2>记录（本机 localStorage）</h2>
    <table class="logtable">
      <thead><tr><th>#</th><th>关卡</th><th>尺寸</th><th>解数</th><th>未知格</th><th>耗时</th><th>检查</th><th>结果</th></tr></thead>
      <tbody id="rows"></tbody>
    </table>
    <div class="empty" id="empty">还没有记录。</div>
  </div>

  <div class="note">
    数据来自 levels/nonogram-multi/pack-*（只内联题面与线索，无答案）。判定按行/列线索重算连续段。<br>
    导出 CSV 字段：participant,order_index,order_mode,level_id,size,solutions,unknown_cells,clue_count,seconds,checks,result。建议每人独立浏览器跑一轮，再合并 CSV 算 Spearman。
  </div>
</div>
<script>
const DATA = ${JSON.stringify(DATA)};
const KEY = 'levelforge-calibration-multi-v1';
const $ = (id) => document.getElementById(id);
const S = { idx: 0, levels: [], cells: [], marks: [], startedAt: 0, checks: 0, elapsed: null, done: false };
let log = JSON.parse(localStorage.getItem(KEY) || '[]');

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 0);
const shuffle = params.get('shuffle') === '1';
S.mode = shuffle ? 'shuffle-' + seed : 'fixed';
if (shuffle) {
  let a = (seed || 1) >>> 0;
  const rnd = () => { a += 0x6D2B79F5; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  S.levels = DATA.levels.slice();
  for (let i = S.levels.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [S.levels[i], S.levels[j]] = [S.levels[j], S.levels[i]];
  }
} else {
  S.levels = DATA.levels.slice();
}
$('mode').textContent = shuffle ? '随机 seed ' + (seed || 1) : '固定';
$('pid').value = localStorage.getItem('levelforge-calibration-pid') || 'p01';
$('pid').addEventListener('change', () => {
  const v = $('pid').value.trim().replace(/[^0-9A-Za-z_-]/g, '').slice(0, 12) || 'p01';
  $('pid').value = v;
  localStorage.setItem('levelforge-calibration-pid', v);
});

function lv() { return S.levels[S.idx]; }
function fmt(ms) {
  const s = Math.max(0, ms) / 1000;
  const m = Math.floor(s / 60);
  const rest = (s - m * 60).toFixed(1).padStart(4, '0');
  return String(m).padStart(2, '0') + ':' + rest;
}
function tick() {
  if (!S.done) $('timer').textContent = fmt(Date.now() - S.startedAt);
}
setInterval(tick, 200);

function persist() { localStorage.setItem(KEY, JSON.stringify(log)); }

function renderLog() {
  const tbody = $('rows');
  tbody.innerHTML = '';
  $('empty').style.display = log.length ? 'none' : '';
  log.forEach((r, i) => {
    const tr = document.createElement('tr');
    const vals = [i + 1, r.level_id, r.size, r.solutions, r.unknown_cells, fmt(r.seconds * 1000), r.checks, r.result];
    vals.forEach((v, j) => {
      const td = document.createElement('td');
      td.textContent = v;
      if (j === 0 || j > 2) td.className = 'num';
      tr.appendChild(td);
    });
    tbody.appendChild(tr);
  });
}

function loadLevel(i) {
  S.idx = Math.max(0, Math.min(S.levels.length - 1, i));
  const l = lv();
  S.cells = new Array(l.rows * l.cols).fill(0);
  S.marks = new Array(l.rows * l.cols).fill(0);
  S.checks = 0;
  S.done = false;
  S.elapsed = null;
  S.startedAt = Date.now();
  $('pick').value = String(S.idx);
  $('size').textContent = l.rows + '×' + l.cols;
  $('sol').textContent = l.solution_count;
  $('unk').textContent = l.unknown;
  $('clues').textContent = l.clue_count;
  $('toast').textContent = '计时中…';
  $('toast').className = 'toast';
  drawBoard();
  $('timer').textContent = '00:00.0';
}

function drawBoard() {
  const l = lv();
  const table = $('board');
  table.innerHTML = '';
  const head = document.createElement('tr');
  head.appendChild(document.createElement('td'));
  for (let c = 0; c < l.cols; c++) {
    const td = document.createElement('td');
    td.className = 'cluecol';
    const div = document.createElement('div');
    const vals = l.col_clues[c].length ? l.col_clues[c] : [0];
    vals.forEach((v) => {
      const line = document.createElement('span');
      line.textContent = v;
      div.appendChild(line);
    });
    td.appendChild(div);
    head.appendChild(td);
  }
  table.appendChild(head);
  for (let r = 0; r < l.rows; r++) {
    const tr = document.createElement('tr');
    const clue = document.createElement('td');
    clue.className = 'clue';
    clue.textContent = l.row_clues[r].join('\u00A0\u00A0') || '0';
    tr.appendChild(clue);
    for (let c = 0; c < l.cols; c++) {
      const p = r * l.cols + c;
      const td = document.createElement('td');
      td.dataset.p = p;
      if (S.cells[p]) td.className = 'f';
      else if (S.marks[p]) td.className = 'mark';
      td.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (S.done) return;
        S.cells[p] = S.cells[p] ? 0 : 1;
        S.marks[p] = 0;
        td.className = S.cells[p] ? 'f' : '';
      });
      tr.appendChild(td);
    }
    table.appendChild(tr);
  }
}

function runsInLine(cells) {
  const runs = [];
  let n = 0;
  for (const v of cells) {
    if (v) n++;
    else if (n) { runs.push(n); n = 0; }
  }
  if (n) runs.push(n);
  return runs;
}
function sameClue(a, b) {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
function check() {
  const l = lv();
  if (S.done) return;
  S.checks++;
  let badRows = 0;
  let badCols = 0;
  const rowBad = [];
  const colBad = [];
  for (let r = 0; r < l.rows; r++) {
    const cells = S.cells.slice(r * l.cols, (r + 1) * l.cols);
    if (!sameClue(runsInLine(cells), l.row_clues[r])) { badRows++; rowBad.push(r + 1); }
  }
  for (let c = 0; c < l.cols; c++) {
    const cells = [];
    for (let r = 0; r < l.rows; r++) cells.push(S.cells[r * l.cols + c]);
    if (!sameClue(runsInLine(cells), l.col_clues[c])) { badCols++; colBad.push(c + 1); }
  }
  if (!badRows && !badCols) {
    S.done = true;
    S.elapsed = (Date.now() - S.startedAt) / 1000;
    $('toast').textContent = '通过 ' + l.level_id + '：耗时 ' + fmt(S.elapsed * 1000) + '，检查 ' + S.checks + ' 次。';
    $('toast').className = 'toast ok';
    record('pass');
  } else {
    $('toast').textContent = '线索不符：行 ' + (rowBad.slice(0, 4).join('、') || '—') + (badRows > 4 ? '…' : '') + '；列 ' + (colBad.slice(0, 4).join('、') || '—') + (badCols > 4 ? '…' : '') + '（共 ' + badRows + ' 行 / ' + badCols + ' 列）';
    $('toast').className = 'toast bad';
  }
}
function giveup() {
  if (S.done) return;
  S.done = true;
  S.elapsed = (Date.now() - S.startedAt) / 1000;
  $('toast').textContent = '已放弃 ' + lv().level_id + '，耗时 ' + fmt(S.elapsed * 1000) + '。';
  $('toast').className = 'toast';
  record('giveup');
}
function record(result) {
  const l = lv();
  log.push({
    participant: $('pid').value.trim() || 'p01',
    order_index: S.idx + 1,
    order_mode: S.mode,
    level_id: l.level_id, pack: l.pack, size: l.rows + 'x' + l.cols, rows: l.rows, cols: l.cols,
    solutions: l.solution_count, unknown_cells: l.unknown, clue_count: l.clue_count,
    seconds: Number(S.elapsed.toFixed(1)), checks: S.checks, result,
  });
  persist();
  renderLog();
}
function reset() {
  if (S.done) return;
  loadLevel(S.idx);
}
$('check').addEventListener('click', check);
$('giveup').addEventListener('click', giveup);
$('reset').addEventListener('click', reset);
$('clear').addEventListener('click', () => {
  if (!log.length) return;
  if (!confirm('清空全部记录？')) return;
  log = [];
  persist();
  renderLog();
});
$('export').addEventListener('click', () => {
  const header = 'participant,order_index,order_mode,level_id,size,solutions,unknown_cells,clue_count,seconds,checks,result';
  const lines = log.map((r) => [r.participant, r.order_index, r.order_mode, r.level_id, r.size, r.solutions, r.unknown_cells, r.clue_count, r.seconds, r.checks, r.result].join(','));
  const blob = new Blob([header + '\\n' + lines.join('\\n') + '\\n'], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'multi-calibration-' + ($('pid').value.trim() || 'p01') + '.csv';
  a.click();
  URL.revokeObjectURL(a.href);
});

const sel = $('pick');
S.levels.forEach((l, i) => {
  const o = document.createElement('option');
  o.value = String(i);
  o.textContent = (i + 1) + '. ' + l.level_id + '（' + l.rows + '×' + l.cols + ' / 解数 ' + l.solution_count + ' / 未知 ' + l.unknown + '）';
  sel.appendChild(o);
});
sel.addEventListener('change', () => loadLevel(Number(sel.value)));
$('next').addEventListener('click', () => {
  if (S.idx < S.levels.length - 1) loadLevel(S.idx + 1);
});
renderLog();
loadLevel(0);
</script>
</body>
</html>
`;

fs.mkdirSync(path.join(ROOT, 'app'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'app', 'calibrate-multi.html'), html);
console.log(JSON.stringify({ out: 'app/calibrate-multi.html', levels: levels.length, bytes: Buffer.byteLength(html), picks: levels.map((l) => `${l.level_id}:${l.rows}x${l.cols}/s${l.solution_count}/u${l.unknown}`) }, null, 2));
