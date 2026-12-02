// 解指纹相似度：同尺寸逐格比；不同尺寸先重采样到公共网格再比。
// 只对「多行等宽」的棋盘指纹生效，避免把推箱子这类单行推法串当成网格。

export const CROSS_GRID = 12;
export const SAME_SIZE_WARN = 0.8;
export const CROSS_SIZE_WARN = 0.9;

export function fingerprintSize(fp) {
  const lines = fp.split('\n');
  return { rows: lines.length, cols: lines[0]?.length ?? 0 };
}

export function sameShape(a, b) {
  const la = a.split('\n');
  const lb = b.split('\n');
  return la.length === lb.length && la.every((line, i) => line.length === lb[i].length);
}

export function similarity(a, b) {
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

export function isGridFingerprint(fp) {
  const lines = fp.split('\n');
  if (lines.length < 2) return false;
  return lines.every((line) => line.length === lines[0].length && line.length > 0);
}

// 最近邻重采样：目标格中心对应的源格。
export function resampleFingerprint(fp) {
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

export function crossSizeSimilarity(a, b) {
  if (!isGridFingerprint(a) || !isGridFingerprint(b)) return 0;
  const ga = resampleFingerprint(a);
  const gb = resampleFingerprint(b);
  let same = 0;
  for (let i = 0; i < ga.length; i++) if (ga[i] === gb[i]) same++;
  return same / ga.length;
}
