// 难度模型 v0.1：口径来自立项方案 §3.3（传播轮数 / 回溯计数 / 首步可推比例）。
// 阈值是立项时写死的，未做人工计时校准前不得调整（F2 校准，Spearman ≥ 0.6 才认）。

export const TIERS = ['D1', 'D2', 'D3', 'D4', 'D5'];

export const TIER_RULE = Object.freeze({
  D1: 'rounds <= 3 and backtracks == 0',
  D2: '4 <= rounds <= 5 and backtracks == 0',
  D3: '6 <= rounds <= 8 and backtracks == 0',
  D4: '9 <= rounds <= 12 and backtracks == 0',
  D5: 'rounds >= 13, or deep backtracking (depth >= 6)',
});

export function tierFor(metrics) {
  const rounds = metrics.rounds ?? 0;
  const backtracks = metrics.backtracks ?? 0;
  const depth = metrics.maxDepth ?? 0;
  if (backtracks > 0 && depth >= 6) return 'D5';
  if (rounds <= 3) return 'D1';
  if (rounds <= 5) return 'D2';
  if (rounds <= 8) return 'D3';
  if (rounds <= 12) return 'D4';
  return 'D5';
}

export function tierIndex(tier) {
  const i = TIERS.indexOf(tier);
  return i < 0 ? null : i;
}

// 难度分（仅用于集内排序，不是对外承诺）
export function difficultyScore(metrics) {
  // 搜索型谜题（推箱子）用最短推数排序，传播指标对它没意义
  if (metrics.pushes != null) return Number((metrics.pushes + 0.5 * (metrics.planWays ?? 1)).toFixed(3));
  return Number(
    ((metrics.rounds ?? 0) + 0.5 * (metrics.backtracks ?? 0) + 2 * (1 - (metrics.firstStepRatio ?? 0))).toFixed(3)
  );
}
