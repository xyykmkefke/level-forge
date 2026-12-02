// 自绘参数化图案库（发布包只允许来自这里，见立项方案 §0.1 版权口径）。
// 全部是程序化几何/字形，不含任何第三方位图。

function raster(fn, rows, cols, supersample = 3) {
  const cells = new Array(rows * cols).fill(0);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let hits = 0;
      for (let i = 0; i < supersample; i++) {
        for (let j = 0; j < supersample; j++) {
          const x = ((c + (j + 0.5) / supersample) / cols) * 2 - 1;
          const y = ((r + (i + 0.5) / supersample) / rows) * 2 - 1;
          if (fn(x, y)) hits++;
        }
      }
      cells[r * cols + c] = hits / (supersample * supersample) >= 0.5 ? 1 : 0;
    }
  }
  return cells;
}

function ellipse(x, y, rx, ry) {
  return (x * x) / (rx * rx) + (y * y) / (ry * ry) <= 1;
}

function segmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const qx = x1 + t * dx;
  const qy = y1 + t * dy;
  return Math.hypot(px - qx, py - qy);
}

function strokes(list) {
  return (x, y) => {
    for (const [x1, y1, x2, y2, t] of list) {
      if (segmentDistance(x, y, x1, y1, x2, y2) <= t) return true;
    }
    return false;
  };
}

const GLYPHS = {
  H: [[-0.55, -0.8, -0.55, 0.8, 0.16], [0.55, -0.8, 0.55, 0.8, 0.16], [-0.55, 0, 0.55, 0, 0.14]],
  T: [[-0.7, -0.72, 0.7, -0.72, 0.17], [0, -0.72, 0, 0.8, 0.15]],
  E: [[-0.55, -0.8, -0.55, 0.8, 0.15], [-0.55, -0.8, 0.6, -0.8, 0.14], [-0.55, 0, 0.4, 0, 0.13], [-0.55, 0.8, 0.6, 0.8, 0.14]],
  L: [[-0.5, -0.8, -0.5, 0.8, 0.16], [-0.5, 0.8, 0.68, 0.8, 0.15]],
  Y: [[-0.62, -0.8, 0, 0, 0.14], [0.62, -0.8, 0, 0, 0.14], [0, 0, 0, 0.8, 0.15]],
  X: [[-0.6, -0.8, 0.6, 0.8, 0.14], [0.6, -0.8, -0.6, 0.8, 0.14]],
  U: [[-0.55, -0.8, -0.55, 0.55, 0.15], [0.55, -0.8, 0.55, 0.55, 0.15], [-0.55, 0.55, 0.55, 0.55, 0.15]],
  K: [[-0.55, -0.8, -0.55, 0.8, 0.16], [-0.4, 0, 0.55, -0.8, 0.13], [-0.4, 0, 0.6, 0.8, 0.13]],
  F: [[-0.55, -0.8, -0.55, 0.8, 0.16], [-0.55, -0.8, 0.6, -0.8, 0.14], [-0.55, -0.05, 0.4, -0.05, 0.13]],
  P: [[-0.5, -0.8, -0.5, 0.8, 0.15], [-0.5, -0.8, 0.35, -0.8, 0.14], [0.35, -0.8, 0.35, -0.05, 0.14], [-0.5, -0.05, 0.35, -0.05, 0.13]],
};

function polygonInside(pts, x, y) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const FAMILIES = [
  {
    id: 'heart',
    label: '心形',
    make: () => (x, y) => {
      const yy = -y * 1.1;
      const xx = x * 1.25;
      const a = xx * xx + yy * yy - 1;
      return a * a * a - xx * xx * yy * yy * yy <= 0;
    },
  },
  {
    id: 'star5',
    label: '五角星',
    make: () => (x, y) => {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.98 : 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const [xi, yi] = pts[i];
        const [xj, yj] = pts[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
      return inside;
    },
  },
  {
    id: 'house',
    label: '房子',
    make: () => (x, y) =>
      (Math.abs(x) <= 0.58 && y >= 0.12 && y <= 0.9) ||
      (y >= -0.82 && y <= 0.12 && Math.abs(x) <= 0.72 * ((y + 0.82) / 0.94)),
  },
  {
    id: 'tree',
    label: '树',
    make: () => (x, y) => {
      const tri = (apexY, baseY, halfW, py, px) => py >= apexY && py <= baseY && Math.abs(px) <= halfW * (py - apexY) / (baseY - apexY);
      return tri(-0.95, -0.1, 0.5, y, x) || tri(-0.25, 0.45, 0.75, y, x) || (Math.abs(x) <= 0.13 && y >= 0.45 && y <= 0.92);
    },
  },
  {
    id: 'diamond',
    label: '菱形',
    make: () => (x, y) => Math.abs(x) / 0.85 + Math.abs(y) / 0.9 <= 1,
  },
  {
    id: 'cross',
    label: '十字',
    make: () => (x, y) => (Math.abs(x) <= 0.19 && Math.abs(y) <= 0.95) || (Math.abs(y) <= 0.19 && Math.abs(x) <= 0.95),
  },
  {
    id: 'arrow',
    label: '箭头',
    make: () => (x, y) =>
      (x >= -0.95 && x <= 0.25 && Math.abs(y) <= 0.2) || (x > 0.25 && x <= 0.95 && Math.abs(y) <= 0.62 * ((0.95 - x) / 0.7)),
  },
  {
    id: 'butterfly',
    label: '蝴蝶',
    make: () => (x, y) => {
      const rot = (px, py, a) => [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a)];
      const [lx, ly] = rot(x + 0.42, y - 0.05, 0.5);
      const [rx, ry] = rot(x - 0.42, y - 0.05, -0.5);
      return ellipse(lx, ly, 0.5, 0.3) || ellipse(rx, ry, 0.5, 0.3) || (Math.abs(x) <= 0.1 && Math.abs(y) <= 0.7);
    },
  },
  {
    id: 'ring',
    label: '圆环',
    make: () => (x, y) => {
      const r = Math.hypot(x / 0.9, y / 0.9);
      return r <= 1 && r >= 0.45;
    },
  },
  {
    id: 'glyph',
    label: '字形',
    make: (rng) => {
      const keys = Object.keys(GLYPHS);
      const key = keys[Math.floor(rng() * keys.length)];
      const fn = strokes(GLYPHS[key]);
      fn.glyph = key;
      return fn;
    },
  },
  {
    id: 'blob-mirrorX',
    label: '镜像块',
    make: (rng) => (x, y) => false, // 由 blobRaster 单独处理
  },
  {
    id: 'triangle',
    label: '三角',
    make: () => (x, y) => polygonInside([[-0.85, -0.8], [0.85, -0.8], [0, 0.85]], x, y),
  },
  {
    id: 'star5-hollow',
    label: '五角星空心',
    make: () => {
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.98 : 0.42;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      const edges = pts.map((p, i) => [p[0], p[1], pts[(i + 1) % pts.length][0], pts[(i + 1) % pts.length][1], 0.1]);
      return strokes(edges);
    },
  },
  {
    id: 'hexagon',
    label: '六边形',
    make: () => {
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3 + Math.PI / 6;
        pts.push([Math.cos(a) * 0.88, Math.sin(a) * 0.88]);
      }
      return (x, y) => polygonInside(pts, x, y);
    },
  },
  {
    id: 'spiral',
    label: '螺旋',
    make: () => (x, y) => {
      const r = Math.hypot(x, y);
      const theta = Math.atan2(y, x) + Math.PI;
      const turns = 2.0;
      const r0 = 0.18 + (0.72 * theta) / (turns * 2 * Math.PI);
      return theta >= 0 && r <= 0.95 && Math.abs(r - r0) <= 0.11;
    },
  },
  {
    id: 'checker',
    label: '棋盘',
    make: () => (x, y) => {
      const bx = Math.floor(((x + 1) / 2) * 5);
      const by = Math.floor(((y + 1) / 2) * 5);
      return (bx + by) % 2 === 0 && x > -0.8 && x < 0.8 && y > -0.8 && y < 0.8;
    },
  },
  {
    id: 'stairs',
    label: '阶梯',
    make: () => (x, y) => {
      const k = Math.min(3, Math.floor(((x + 0.8) / 1.6) * 4));
      const top = -0.8 + (k + 1) * 0.4;
      return x >= -0.8 && x <= 0.8 && y >= -0.8 && y <= top - 0.02;
    },
  },
  {
    id: 'hanzi-kou',
    label: '汉字-口',
    make: () =>
      strokes([
        [-0.58, -0.55, 0.58, -0.55, 0.11],
        [0.58, -0.55, 0.58, 0.62, 0.11],
        [0.58, 0.62, -0.58, 0.62, 0.11],
        [-0.58, 0.62, -0.58, -0.55, 0.11],
      ]),
  },
  {
    id: 'hanzi-shan',
    label: '汉字-山',
    make: () =>
      strokes([
        [-0.78, 0.6, 0.78, 0.6, 0.1],
        [0, -0.78, 0, 0.6, 0.1],
        [-0.6, 0.02, -0.6, 0.6, 0.1],
        [0.6, -0.12, 0.6, 0.6, 0.1],
      ]),
  },
  {
    id: 'hanzi-ri',
    label: '汉字-日',
    make: () =>
      strokes([
        [-0.5, -0.7, 0.5, -0.7, 0.1],
        [0.5, -0.7, 0.5, 0.72, 0.1],
        [0.5, 0.72, -0.5, 0.72, 0.1],
        [-0.5, 0.72, -0.5, -0.7, 0.1],
        [-0.5, 0.02, 0.5, 0.02, 0.09],
      ]),
  },
  {
    id: 'hanzi-wang',
    label: '汉字-王',
    make: () =>
      strokes([
        [-0.66, -0.62, 0.66, -0.62, 0.1],
        [-0.42, -0.02, 0.42, -0.02, 0.09],
        [-0.76, 0.6, 0.76, 0.6, 0.1],
        [0, -0.62, 0, 0.6, 0.1],
      ]),
  },
];

function blobMirrorX(rng, rows, cols) {
  const grid = new Array(rows * cols).fill(0);
  const half = Math.floor(cols / 2);
  let r = Math.floor(rows / 2);
  let c = Math.floor(half / 2);
  const steps = Math.floor((rows * cols) / 6);
  for (let i = 0; i < steps; i++) {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if (rr >= 1 && rr < rows - 1 && cc >= 1 && cc < half && rng() < 0.55) grid[rr * cols + cc] = 1;
      }
    }
    r += Math.floor(rng() * 3) - 1;
    c += Math.floor(rng() * 3) - 1;
    r = Math.max(1, Math.min(rows - 2, r));
    c = Math.max(1, Math.min(half - 1, c));
  }
  for (let rr = 0; rr < rows; rr++) {
    for (let cc = 0; cc < half; cc++) {
      const v = grid[rr * cols + cc];
      grid[rr * cols + (cols - 1 - cc)] = v;
    }
  }
  return grid;
}

// 块状马赛克：镜像对称，按整数块放大（15×15 → 5×5 块，每块 3×3）。
function mosaic(rng, rows, cols) {
  const block = rows % 3 === 0 && cols % 3 === 0 ? 3 : rows % 2 === 0 && cols % 2 === 0 ? 2 : 1;
  if (block < 2) return null;
  const bh = rows / block;
  const bw = cols / block;
  const density = 0.28 + rng() * 0.34;
  const sym = Math.floor(rng() * 4); // 0 无对称 / 1 左右 / 2 上下 / 3 中心
  const grid = Array.from({ length: bh }, () => new Array(bw).fill(0));
  for (let r = 0; r < bh; r++) {
    for (let c = 0; c < bw; c++) grid[r][c] = rng() < density ? 1 : 0;
  }
  if (sym === 1) {
    for (let r = 0; r < bh; r++) for (let c = 0; c < Math.ceil(bw / 2); c++) grid[r][bw - 1 - c] = grid[r][c];
  } else if (sym === 2) {
    for (let r = 0; r < Math.ceil(bh / 2); r++) for (let c = 0; c < bw; c++) grid[bh - 1 - r][c] = grid[r][c];
  } else if (sym === 3) {
    for (let r = 0; r < bh; r++) {
      for (let c = 0; c < bw; c++) {
        const rr = Math.min(r, bh - 1 - r);
        const cc = Math.min(c, bw - 1 - c);
        grid[r][c] = grid[rr][cc];
      }
    }
  }
  // 随机挖洞，避免纯色块堆叠
  const holes = Math.floor(rng() * 7);
  for (let k = 0; k < holes; k++) {
    const r = Math.floor(rng() * bh);
    const c = Math.floor(rng() * bw);
    grid[r][c] = 0;
    if (sym === 1) grid[r][bw - 1 - c] = 0;
    if (sym === 2) grid[bh - 1 - r][c] = 0;
    if (sym === 3) {
      grid[r][bw - 1 - c] = 0;
      grid[bh - 1 - r][c] = 0;
      grid[bh - 1 - r][bw - 1 - c] = 0;
    }
  }
  const cells = new Array(rows * cols).fill(0);
  for (let r = 0; r < bh; r++) {
    for (let c = 0; c < bw; c++) {
      if (!grid[r][c]) continue;
      for (let dr = 0; dr < block; dr++) {
        for (let dc = 0; dc < block; dc++) cells[(r * block + dr) * cols + c * block + dc] = 1;
      }
    }
  }
  return cells;
}

/**
 * 采样一张图案。返回 { family, label, cells(rows*cols 的 0/1), fillRatio }
 * family 固定时只从该族采样（生成器用来保证多族覆盖）。
 * variant: 'morph' 时在栅格上做笔画级形变（加粗 / 变细 / 断笔），只影响显式开启的调用。
 */
export function samplePattern(rng, { rows = 15, cols = 15, family: pinned = null, variant = null } = {}) {
  const allIds = ['mosaic', ...FAMILIES.map((f) => f.id)];
  const chosen = pinned || allIds[Math.floor(rng() * allIds.length)];
  if (chosen === 'mosaic') {
    const cells = mosaic(rng, rows, cols);
    if (cells) {
      const filled = cells.reduce((a, b) => a + b, 0);
      return { family: 'mosaic', label: '块状马赛克', cells, fillRatio: filled / cells.length };
    }
  }
  const family = FAMILIES.find((f) => f.id === chosen) || FAMILIES[0];
  let cells;
  let label = family.label;
  if (family.id === 'blob-mirrorX') {
    cells = blobMirrorX(rng, rows, cols);
  } else {
    const base = family.make(rng);
    // 棋盘/螺旋靠「对齐」和「比例」成立，随机缩放与位移会把它们画糊，直接跳过
    const structural = family.id === 'checker' || family.id === 'spiral';
    const scale = structural ? 1 : 0.7 + rng() * 0.25;
    const dx = structural ? 0 : (rng() - 0.5) * 0.12;
    const dy = structural ? 0 : (rng() - 0.5) * 0.12;
    const flip = structural ? 1 : rng() < 0.35 ? -1 : 1;
    const fn = (x, y) => base(((x - dx) * flip) / scale, (y - dy) / scale);
    cells = raster(fn, rows, cols);
    if (base.glyph) label = `字形-${base.glyph}`;
  }
  const shaped = variant === 'morph' ? morphCells(cells, rows, cols, rng) : cells;
  const filled = shaped.reduce((a, b) => a + b, 0);
  return { family: family.id, label, cells: shaped, fillRatio: filled / shaped.length };
}

// 笔画级形变：在栅格上改粗细或打断，用来给「同一字形」制造真正的关卡差异
function morphCells(cells, rows, cols, rng) {
  const out = cells.slice();
  const at = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? cells[r * cols + c] : 0);
  const mode = rng();
  if (mode < 0.30) return out;
  if (mode < 0.55) {
    // 加粗：空位四邻里至少 3 个已填才补，避免把整块填实
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (cells[r * cols + c]) continue;
        const n = at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1);
        if (n >= 3) out[r * cols + c] = 1;
      }
    }
    return out;
  }
  if (mode < 0.78) {
    // 变细：四邻里有 2 个以上空位的边沿格去掉
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (!cells[r * cols + c]) continue;
        const empty = 4 - (at(r - 1, c) + at(r + 1, c) + at(r, c - 1) + at(r, c + 1));
        if (empty >= 2) out[r * cols + c] = 0;
      }
    }
    return out;
  }
  // 断笔：找一段长度 ≥4 的横笔，抹掉中间 1–2 格
  const runs = [];
  for (let r = 0; r < rows; r++) {
    let start = -1;
    for (let c = 0; c <= cols; c++) {
      const on = c < cols && cells[r * cols + c];
      if (on && start < 0) start = c;
      if (!on && start >= 0) {
        if (c - start >= 4) runs.push([r, start, c - 1]);
        start = -1;
      }
    }
  }
  if (!runs.length) return out;
  const [r, s, e] = runs[Math.floor(rng() * runs.length)];
  const len = rng() < 0.5 ? 1 : 2;
  const from = s + 1 + Math.floor(rng() * Math.max(1, e - s - len));
  for (let c = from; c <= Math.min(e, from + len - 1); c++) out[r * cols + c] = 0;
  return out;
}

export const FAMILY_IDS = ['mosaic', ...FAMILIES.map((f) => f.id)];
export const FAMILY_LABELS = Object.fromEntries([['mosaic', '块状马赛克'], ...FAMILIES.map((f) => [f.id, f.label])]);
