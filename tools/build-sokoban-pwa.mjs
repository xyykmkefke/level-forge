// 生成推箱子单文件 PWA：把 pack-01 的题面与最优推法内联进一个 html。
// 用法：node tools/build-sokoban-pwa.mjs [--pack 01] [--out app/sokoban.html]
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'app/sokoban.html');

function loadPack(name) {
  const puzzles = JSON.parse(readFileSync(resolve(root, `levels/sokoban/${name}/puzzles.json`), 'utf8'));
  const answers = JSON.parse(readFileSync(resolve(root, `answers/sokoban/${name}.json`), 'utf8'));
  const levels = puzzles.levels.map((lv) => {
    const plan = (answers[lv.level_id] || {}).plan || [];
    return {
      level_id: lv.level_id,
      rows: lv.rows,
      cols: lv.cols,
      tier: lv.difficulty_tier,
      map: lv.map,
      pushes: plan.filter((s) => s.dir).length,
      plan: plan.map((s) => ({ box: s.box, dest: s.dest, dir: s.dir })),
    };
  });
  let gate = null;
  try {
    const s = JSON.parse(readFileSync(resolve(root, `levels/sokoban/${name}/report.json`), 'utf8')).summary || {};
    gate = { pass: s.passed !== false && (s.block || 0) === 0, block: s.block || 0, warn: s.warn || 0, info: s.info || 0 };
  } catch { gate = null; }
  const tiers = {};
  for (const lv of puzzles.levels) tiers[lv.difficulty_tier] = (tiers[lv.difficulty_tier] || 0) + 1;
  return { pack: puzzles.pack_id, solver: puzzles.solver_version, ruleset: puzzles.ruleset_hash, total: puzzles.level_count, gate, tiers, levels };
}

const packs = [];
for (const name of readdirSync(resolve(root, 'levels/sokoban'))) {
  if (!/^pack-\d+$/.test(name)) continue;
  const need = [resolve(root, `levels/sokoban/${name}/puzzles.json`), resolve(root, `answers/sokoban/${name}.json`)];
  if (!need.every((p) => existsSync(p))) continue;
  packs.push(loadPack(name));
}
if (!packs.length) throw new Error('没有可用的推箱子关卡包');

const html = `<!doctype html><html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>推箱子 · level-forge 样板</title>
<style>
  :root {
    --bg: #10131a;
    --panel: #171b24;
    --line: #262c38;
    --dim: #8390a6;
    --text: #e7ecf6;
    --wall: #3a4257;
    --floor: #1b2130;
    --box: #e0a860;
    --box-done: #5ec489;
    --goal: #4f7bd8;
    --player: #6fa8ff;
    --wrong: #f0685e;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    min-height: 100vh;
    background: var(--bg);
    color: var(--text);
    font-family: "Segoe UI", "PingFang SC", system-ui, sans-serif;
  }
  .wrap { width: 1000px; max-width: 96vw; margin: 28px auto 40px; }
  h1 { font-size: 22px; margin: 0 0 4px; letter-spacing: 1px; }
  .sub { color: var(--dim); font-size: 12px; }
  .bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 12px; }
  button {
    background: var(--panel);
    color: var(--text);
    border: 1px solid var(--line);
    border-radius: 8px;
    padding: 7px 12px;
    font-size: 13px;
    cursor: pointer;
  }
  button:hover { border-color: #3a4354; }
  .pill {
    border: 1px solid var(--line);
    border-radius: 999px;
    padding: 5px 11px;
    font-size: 12px;
    color: var(--dim);
  }
  .pill b { color: var(--text); font-weight: 600; }
  select { background: transparent; color: var(--text); border: 1px solid var(--line); border-radius: 6px; padding: 2px 5px; font-size: 12px; }
  .stage { display: grid; grid-template-columns: max-content max-content; gap: 18px; align-items: start; }
  .board {
    display: grid;
    grid-template-columns: repeat(var(--cols), 36px);
    grid-template-rows: repeat(var(--rows), 36px);
    gap: 4px;
    padding: 12px;
    background: #0b0e14;
    border: 1px solid var(--line);
    border-radius: 12px;
  }
  .cell {
    border: 1px solid #232a3a;
    border-radius: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 15px;
    line-height: 1;
    user-select: none;
  }
  .wall { background: var(--wall); border-color: #4a546c; }
  .floor { background: var(--floor); }
  .goal::after {
    content: "";
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--goal);
    opacity: .85;
    position: absolute;
  }
  .cell { position: relative; }
  .box {
    position: absolute;
    inset: 5px;
    border-radius: 5px;
    background: var(--box);
    box-shadow: inset 0 -3px 0 rgba(0,0,0,.18);
  }
  .box.done { background: var(--box-done); }
  .player { position: absolute; inset: 8px; border-radius: 50%; background: var(--player); }
  .side { display: grid; gap: 10px; align-content: start; }
  .pad { display: grid; grid-template-columns: repeat(3, 46px); grid-template-rows: repeat(3, 46px); gap: 6px; }
  .pad button { padding: 0; font-size: 18px; }
  .pad .sp { visibility: hidden; }
  .toast { min-height: 22px; margin-top: 14px; font-size: 13px; color: var(--dim); }
  #done {
    display: none;
    margin-top: 12px;
    padding: 10px 14px;
    border-radius: 10px;
    background: #12251a;
    border: 1px solid #2d6b46;
    color: #9fe0b6;
    font-size: 14px;
  }
  .note { margin-top: 26px; font-size: 12px; color: #6b7789; line-height: 1.8; }
  @media (max-width: 820px) {
    .wrap { margin-top: 16px; }
    .stage { grid-template-columns: 1fr; }
    .board { grid-template-columns: repeat(var(--cols), 26px); grid-template-rows: repeat(var(--rows), 26px); gap: 3px; padding: 8px; }
    .pad { grid-template-columns: repeat(3, 52px); grid-template-rows: repeat(3, 52px); }
    .pad button { font-size: 20px; }
  }
</style>
<body>
<div class="wrap">
  <h1>推箱子 · level-forge 样板</h1>
  <div class="sub" id="meta">sokoban-pack-01 · 24 关 · 实验语料（不进发布面）</div>

  <div class="bar">
    <button id="prev">← 上一关</button>
    <span class="pill" id="counter">第 <b>1 / 24</b> 关</span>
    <span class="pill" id="lvname">—</span>
    <span class="pill" id="lvtier">—</span>
    <button id="next">下一关 →</button>
  </div>
  <div class="bar">
    <span class="pill">关卡集 <select id="packsel"></select></span>
    <span class="pill" id="gate">—</span>
  </div>
  <div class="bar">
    <button id="undo">撤回</button>
    <button id="reset">重来</button>
    <button id="demo">看演示</button>
    <span class="pill">推数 <b id="pushes">0</b> / 最优 <b id="best">0</b></span>
    <span class="pill">步数 <b id="moves">0</b></span>
  </div>

  <div class="stage">
    <div class="board" id="board" tabindex="0"></div>
    <div class="side">
      <div class="pad">
        <button class="sp"></button>
        <button data-dir="U">↑</button>
        <button class="sp"></button>
        <button data-dir="L">←</button>
        <button data-dir="D">↓</button>
        <button data-dir="R">→</button>
      </div>
      <div class="sub">方向键 / WASD 移动；一个人只推一格。</div>
    </div>
  </div>

  <div class="toast" id="toast">把箱子推到蓝色圆点上。</div>
  <div class="done" id="done"></div>

  <div class="note">
    数据来自 levels/sokoban/<span id="srcpack">pack-01</span>（<span id="srccount">24</span> 关，含最优推法，仅供本地验证）；求解器 sokoban-solver/0.2.0。<br>
    单文件、零外部请求；「看演示」按求解器给出的推法逐步播放。
  </div>
</div>

<script>
const DATA = ${JSON.stringify({ packs }, null, 0)};

const DELTA = { U: [-1, 0], D: [1, 0], L: [0, -1], R: [0, 1] };
const OPP = { U: 'D', D: 'U', L: 'R', R: 'L' };
const $ = (id) => document.getElementById(id);

const S = { pack: 0, idx: 0, cells: [], boxes: new Set(), goals: new Set(), player: 0, pushes: 0, moves: 0, history: [], playing: false, timer: null };
const P = () => DATA.packs[S.pack];
let swipe = null;

function lv() { return P().levels[S.idx]; }

function parse(m) {
  const rows = m.length, cols = m[0].length;
  const cells = [];
  const boxes = new Set();
  const goals = new Set();
  let player = -1;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = m[r][c];
      const p = r * cols + c;
      cells[p] = ch === '#' ? '#' : ' ';
      if (ch === '.' || ch === '*' || ch === '+') goals.add(p);
      if (ch === '$' || ch === '*') boxes.add(p);
      if (ch === '@' || ch === '+') player = p;
    }
  }
  return { rows, cols, cells, boxes, goals, player };
}

function loadLevel(idx) {
  stopDemo();
  S.idx = (idx + P().levels.length) % P().levels.length;
  const state = parse(lv().map);
  S.rows = state.rows; S.cols = state.cols;
  S.cells = state.cells;
  S.boxes = state.boxes;
  S.goals = state.goals;
  S.player = state.player;
  S.pushes = 0; S.moves = 0; S.history = [];
  $('done').style.display = 'none';
  $('toast').textContent = '把箱子推到蓝色圆点上。';
  $('lvname').textContent = lv().level_id;
  $('lvtier').textContent = lv().tier;
  $('best').textContent = String(lv().pushes);
  $('counter').innerHTML = '第 <b>' + (S.idx + 1) + ' / ' + P().levels.length + '</b> 关';
  render();
  $('board').focus();
}

function render() {
  const board = $('board');
  board.style.setProperty('--rows', S.rows);
  board.style.setProperty('--cols', S.cols);
  board.innerHTML = '';
  for (let p = 0; p < S.rows * S.cols; p++) {
    const d = document.createElement('div');
    d.className = 'cell ' + (S.cells[p] === '#' ? 'wall' : 'floor');
    if (S.goals.has(p)) d.classList.add('goal');
    if (S.boxes.has(p)) {
      const b = document.createElement('div');
      b.className = 'box' + (S.goals.has(p) ? ' done' : '');
      d.appendChild(b);
    }
    if (S.player === p) {
      const pl = document.createElement('div');
      pl.className = 'player';
      d.appendChild(pl);
    }
    board.appendChild(d);
  }
  $('pushes').textContent = String(S.pushes);
  $('moves').textContent = String(S.moves);
}

function walkable(p, boxes) {
  return S.cells[p] !== '#' && !boxes.has(p);
}

function move(dir) {
  if (S.playing) return;
  const [dr, dc] = DELTA[dir];
  const r = Math.floor(S.player / S.cols), c = S.player % S.cols;
  const nr = r + dr, nc = c + dc;
  if (nr < 0 || nr >= S.rows || nc < 0 || nc >= S.cols) return;
  const t = nr * S.cols + nc;
  if (S.cells[t] === '#') return;
  if (S.boxes.has(t)) {
    const br = nr + dr, bc = nc + dc;
    if (br < 0 || br >= S.rows || bc < 0 || bc >= S.cols) return;
    const b = br * S.cols + bc;
    if (S.cells[b] === '#' || S.boxes.has(b)) return;
    S.history.push({ player: S.player, from: t, to: b, pushed: true });
    S.boxes.delete(t);
    S.boxes.add(b);
    S.player = t;
    S.pushes++;
    S.moves++;
  } else {
    S.history.push({ player: S.player, pushed: false });
    S.player = t;
    S.moves++;
  }
  $('done').style.display = 'none';
  $('toast').textContent = '把箱子推到蓝色圆点上。';
  render();
  checkWin();
}

function checkWin() {
  const all = [...S.goals].every((g) => S.boxes.has(g)) && S.boxes.size === S.goals.size;
  if (!all) return;
  $('toast').textContent = '全部箱子已归位。';
  $('done').style.display = 'block';
  $('done').textContent = '完成 ' + lv().level_id + '（' + lv().tier + '），推数 ' + S.pushes + '（最优 ' + lv().pushes + '），步数 ' + S.moves + '。';
}

function undo() {
  if (S.playing) return;
  const h = S.history.pop();
  if (!h) { $('toast').textContent = '没有可撤回的步骤。'; return; }
  if (h.pushed) {
    S.boxes.delete(h.to);
    S.boxes.add(h.from);
    S.pushes--;
  }
  S.player = h.player;
  S.moves--;
  $('done').style.display = 'none';
  $('toast').textContent = '已撤回一步。';
  render();
}

// 玩家寻路：只在空地走（不穿墙、不穿箱），用于把演示里的「推」串起来。
function pathTo(start, target, boxes) {
  if (start === target) return [];
  const prev = new Map([[start, -1]]);
  const q = [start];
  while (q.length) {
    const p = q.shift();
    const r = Math.floor(p / S.cols), c = p % S.cols;
    for (const dir of ['U', 'D', 'L', 'R']) {
      const [dr, dc] = DELTA[dir];
      const nr = r + dr, nc = c + dc;
      if (nr < 0 || nr >= S.rows || nc < 0 || nc >= S.cols) continue;
      const n = nr * S.cols + nc;
      if (prev.has(n) || !walkable(n, boxes)) continue;
      prev.set(n, p);
      if (n === target) {
        const out = [];
        let cur = n;
        while (cur !== start) { out.push(cur); cur = prev.get(cur); }
        return out.reverse();
      }
      q.push(n);
    }
  }
  return null;
}

function dirBetween(a, b) {
  const ra = Math.floor(a / S.cols), ca = a % S.cols;
  const rb = Math.floor(b / S.cols), cb = b % S.cols;
  if (rb === ra - 1) return 'U';
  if (rb === ra + 1) return 'D';
  if (cb === ca - 1) return 'L';
  if (cb === ca + 1) return 'R';
  return null;
}

function startDemo() {
  stopDemo();
  loadLevel(S.idx);
  S.playing = true;
  $('toast').textContent = '按求解器给出的推法演示中…';
  const plan = lv().plan.slice();
  let step = 0;
  const tick = () => {
    if (!S.playing) return;
    if (step >= plan.length) {
      S.playing = false;
      checkWin();
      $('toast').textContent = S.playing ? '' : '演示结束。';
      return;
    }
    const push = plan[step];
    const box = [...S.boxes].find((b) => b === push.box);
    if (box == null) { S.playing = false; $('toast').textContent = '演示中断：箱子位置与计划不一致。'; return; }
    const dir = push.dir;
    const [dr, dc] = DELTA[dir];
    // 站位：箱子背后
    const br = Math.floor(box / S.cols) - dr, bc = (box % S.cols) - dc;
    const behind = br * S.cols + bc;
    const path = pathTo(S.player, behind, S.boxes);
    if (!path) { S.playing = false; $('toast').textContent = '演示中断：玩家走不到箱子背后。'; return; }
    let i = 0;
    const walk = () => {
      if (!S.playing) return;
      if (i < path.length) {
        const n = path[i++];
        S.player = n;
        S.moves++;
        render();
        S.timer = setTimeout(walk, 90);
        return;
      }
      // 推一步
      if (S.boxes.has(box)) {
        const t = box + (dr * S.cols + dc);
        S.history.push({ player: S.player, from: box, to: t, pushed: true });
        S.boxes.delete(box);
        S.boxes.add(t);
        S.player = box;
        S.pushes++;
        S.moves++;
        render();
        checkWin();
      }
      step++;
      S.timer = setTimeout(tick, 120);
    };
    walk();
  };
  tick();
}

function stopDemo() {
  S.playing = false;
  if (S.timer) { clearTimeout(S.timer); S.timer = null; }
}

window.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  const map = { arrowup: 'U', w: 'U', arrowdown: 'D', s: 'D', arrowleft: 'L', a: 'L', arrowright: 'R', d: 'R' };
  if (map[k]) { e.preventDefault(); move(map[k]); }
  if (k === 'z') undo();
  if (k === 'r') loadLevel(S.idx);
});

$('board').addEventListener('pointerdown', (e) => { $('board').focus(); swipe = { x: e.clientX, y: e.clientY }; });
$('board').addEventListener('pointerup', (e) => {
  if (!swipe) return;
  const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y;
  swipe = null;
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
  move(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'R' : 'L') : (dy > 0 ? 'D' : 'U'));
});
document.querySelectorAll('[data-dir]').forEach((b) => b.addEventListener('click', () => move(b.dataset.dir)));
$('prev').addEventListener('click', () => loadLevel(S.idx - 1));
$('next').addEventListener('click', () => loadLevel(S.idx + 1));
$('undo').addEventListener('click', undo);
$('reset').addEventListener('click', () => loadLevel(S.idx));
$('demo').addEventListener('click', startDemo);

function refreshPackMeta() {
  const p = P();
  $('meta').textContent = p.pack + ' · 收录 ' + p.levels.length + '/' + p.total + ' 关 · ruleset ' + p.ruleset.slice(0, 14) + '… · ' + p.solver;
  $('srcpack').textContent = p.pack.replace('sokoban-', '');
  $('srccount').textContent = p.levels.length;
  $('gate').textContent = p.gate
    ? '包校验 ' + (p.gate.pass ? 'PASS' : 'FAIL') + ' · block ' + p.gate.block + ' / warn ' + p.gate.warn + ' / info ' + p.gate.info
    : '包校验 无报告';
  $('gate').style.color = p.gate && !p.gate.pass ? 'var(--wrong)' : '';
}

const sel = $('packsel');
DATA.packs.forEach((p, i) => {
  const o = document.createElement('option');
  o.value = String(i);
  o.textContent = p.pack + '（' + p.total + ' 关）';
  sel.appendChild(o);
});
sel.addEventListener('change', () => {
  S.pack = Number(sel.value);
  S.idx = 0;
  refreshPackMeta();
  loadLevel(0);
});
refreshPackMeta();
loadLevel(0);
</script>
</body>
</html>
`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, html);
console.log(JSON.stringify({ out: `app/${out.split(/[\\/]/).pop()}`, packs: packs.map((p) => ({ pack: p.pack, levels: p.levels.length, gate: p.gate })), bytes: Buffer.byteLength(html) }));
