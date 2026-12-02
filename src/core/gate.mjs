// 集级门禁：一关合格 ≠ 一包合格。重号 / 难度断崖 / 主题重复 / 答案泄露 / 分片容量。
import { tierIndex } from './difficulty.mjs';

export const SEVERITY = { BLOCK: 'block', WARN: 'warn', INFO: 'info' };

const DEFAULT_THRESHOLDS = Object.freeze({
  maxTierDrop: 2, // 相邻关差分超过 2 档即告警
  similarityWarn: 0.8, // 同尺寸解指纹相似度 ≥ 0.8 视为主题重复
  crossSizeWarn: 0.9, // 不同尺寸（重采样到 12×12）相似度 ≥ 0.9 视为同一图案换尺寸重发
  maxLevelsPerShard: 100,
  maxShardBytes: 512 * 1024,
});

const CROSS_GRID = 12;

function similarity(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  if (la.length !== lb.length) return 0;
  let same = 0;
  let total = 0;
  for (let i = 0; i < la.length; i++) {
    if (la[i].length !== lb[i].length) return 0;
    for (let j = 0; j < la[i].length; j++) {
      total++;
      if (la[i][j] === lb[i][j]) same++;
    }
  }
  return total ? same / total : 0;
}

// 不同尺寸的解指纹无法逐格比对，按最近邻重采样到 12×12 公共网格再算一致率。
function resampleFingerprint(fp) {
  const lines = fp.split('\n');
  const rows = lines.length;
  const cols = lines[0].length;
  const out = [];
  for (let r = 0; r < CROSS_GRID; r++) {
    const sr = Math.min(rows - 1, Math.floor((r + 0.5) * rows / CROSS_GRID));
    for (let c = 0; c < CROSS_GRID; c++) {
      const sc = Math.min(cols - 1, Math.floor((c + 0.5) * cols / CROSS_GRID));
      out.push(lines[sr][sc]);
    }
  }
  return out.join('');
}

function crossSizeSimilarity(a, b) {
  const ga = resampleFingerprint(a);
  const gb = resampleFingerprint(b);
  let same = 0;
  for (let i = 0; i < ga.length; i++) if (ga[i] === gb[i]) same++;
  return same / ga.length;
}

function sameShape(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  return la.length === lb.length && la.every((line, i) => line.length === lb[i].length);
}

// 只有「多行等宽」的指纹才是棋盘网格（数织/数独）；推箱子是单行推法串，不能跨尺寸重采样。
function isGridFingerprint(fp) {
  const lines = fp.split('\n');
  if (lines.length < 2) return false;
  return lines.every((line) => line.length === lines[0].length && line.length > 0);
}

/**
 * @param manifest 包级 manifest（含 levels 数组）
 * @param puzzlesJson 要发布的题面数据（不含答案）
 * @param answers level_id → 答案对象（仅本地校验用，出口即丢弃）
 * @param adapter 用来算解指纹
 * @param globalIndex 跨包解哈希索引（pack_id → solution_hash 列表或反向表）
 */
export function checkPack({
  manifest,
  puzzlesJson,
  answers = {},
  adapter,
  globalIndex = {},
  thresholds = {},
}) {
  const th = { ...DEFAULT_THRESHOLDS, ...thresholds };
  const checks = [];
  const levels = manifest.levels || [];
  const add = (id, severity, message, details = {}) => checks.push({ id, severity, message, details });

  // 1. 重号
  const seen = new Map();
  let dup = 0;
  for (const lv of levels) {
    if (seen.has(lv.solution_hash)) {
      dup++;
      add('duplicate-solution', SEVERITY.BLOCK, `包内重复解：${lv.level_id} 与 ${seen.get(lv.solution_hash)} 同解`, {
        level_id: lv.level_id,
        duplicate_of: seen.get(lv.solution_hash),
        solution_hash: lv.solution_hash,
      });
    } else {
      seen.set(lv.solution_hash, lv.level_id);
    }
    const other = globalIndex[lv.solution_hash];
    if (other && other.pack_id && other.pack_id !== manifest.pack_id) {
      // 同一个 level_id 带同一解跨版本延续是合法的「携带」；只有换了 id 复用旧解才算跨包重复
      if (other.level_id === lv.level_id) continue;
      add('cross-pack-duplicate', SEVERITY.BLOCK, `跨包重复解：${lv.level_id} 已在 ${other.pack_id}/${other.level_id}`, {
        level_id: lv.level_id,
        other: other,
      });
    }
  }
  if (!dup) add('duplicate-solution', SEVERITY.INFO, `包内无重复解（${levels.length} 关）`);

  // 2. 难度断崖
  let cliffs = 0;
  for (let i = 1; i < levels.length; i++) {
    const a = tierIndex(levels[i - 1].difficulty_tier);
    const b = tierIndex(levels[i].difficulty_tier);
    if (a === null || b === null) continue;
    if (Math.abs(b - a) > th.maxTierDrop) {
      cliffs++;
      add(
        'difficulty-cliff',
        SEVERITY.WARN,
        `难度断崖：${levels[i - 1].level_id}(${levels[i - 1].difficulty_tier}) → ${levels[i].level_id}(${levels[i].difficulty_tier})`,
        { from: levels[i - 1].level_id, to: levels[i].level_id, from_tier: levels[i - 1].difficulty_tier, to_tier: levels[i].difficulty_tier }
      );
    }
  }
  if (!cliffs) add('difficulty-cliff', SEVERITY.INFO, '难度曲线无断崖（相邻差分 ≤ 2 档）');

  // 3. 主题重复（图案相似度）
  const prints = levels
    .filter((lv) => answers[lv.level_id])
    .map((lv) => ({ level_id: lv.level_id, fp: adapter.fingerprint(answers[lv.level_id]) }));
  let similar = 0;
  let crossSimilar = 0;
  for (let i = 0; i < prints.length; i++) {
    for (let j = i + 1; j < prints.length; j++) {
      const same = sameShape(prints[i].fp, prints[j].fp);
      if (!same && !(isGridFingerprint(prints[i].fp) && isGridFingerprint(prints[j].fp))) continue;
      const score = same ? similarity(prints[i].fp, prints[j].fp) : crossSizeSimilarity(prints[i].fp, prints[j].fp);
      const threshold = same ? th.similarityWarn : th.crossSizeWarn;
      if (score >= threshold) {
        if (same) similar++;
        else crossSimilar++;
        add(
          same ? 'theme-repeat' : 'theme-repeat-cross-size',
          SEVERITY.WARN,
          `${same ? '图案重复' : '跨尺寸图案重复'}：${prints[i].level_id} ≈ ${prints[j].level_id}（相似度 ${score.toFixed(3)}）`,
          {
            a: prints[i].level_id,
            b: prints[j].level_id,
            similarity: Number(score.toFixed(3)),
            crossSize: !same,
          }
        );
      }
    }
  }
  if (!similar) add('theme-repeat', SEVERITY.INFO, `图案无高相似对（阈值 ${th.similarityWarn}）`);
  if (!crossSimilar) add('theme-repeat-cross-size', SEVERITY.INFO, `跨尺寸图案无高相似对（阈值 ${th.crossSizeWarn}）`);

  // 4. 答案泄露：题面数据里不得出现答案指纹或 solution/answer 字段
  const raw = JSON.stringify(puzzlesJson);
  const leaks = [];
  for (const p of prints) {
    const compact = p.fp.replace(/\n/g, '');
    const dense = p.fp.replace(/\n/g, ',');
    if (raw.includes(compact) || raw.includes(dense)) leaks.push(p.level_id);
  }
  if (raw.includes('"solution"') || raw.includes('"answers"')) {
    add('answer-leak', SEVERITY.BLOCK, '题面数据里出现 solution/answers 字段', {});
  } else if (leaks.length) {
    add('answer-leak', SEVERITY.BLOCK, `题面数据里能直接读到答案：${leaks.join(', ')}`, { levels: leaks });
  } else {
    add('answer-leak', SEVERITY.INFO, '题面数据不含答案指纹，也不含 solution/answers 字段');
  }

  // 5. 容量与分片
  const bytes = Buffer.byteLength(JSON.stringify(puzzlesJson), 'utf8');
  if (levels.length > th.maxLevelsPerShard) {
    add('shard-capacity', SEVERITY.BLOCK, `单包关数 ${levels.length} 超过分片上限 ${th.maxLevelsPerShard}`, { level_count: levels.length });
  } else if (bytes > th.maxShardBytes) {
    add('shard-capacity', SEVERITY.WARN, `单包题面体积 ${bytes}B 超过 ${th.maxShardBytes}B`, { bytes });
  } else {
    add('shard-capacity', SEVERITY.INFO, `容量合规：${levels.length} 关 / ${bytes}B`, { level_count: levels.length, bytes });
  }

  const summary = {
    block: checks.filter((c) => c.severity === SEVERITY.BLOCK).length,
    warn: checks.filter((c) => c.severity === SEVERITY.WARN).length,
    info: checks.filter((c) => c.severity === SEVERITY.INFO).length,
    passed: checks.filter((c) => c.severity === SEVERITY.BLOCK).length === 0,
  };
  return { pack_id: manifest.pack_id, type: manifest.type, thresholds: th, summary, checks };
}
