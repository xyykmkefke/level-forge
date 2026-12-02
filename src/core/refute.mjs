// 有界反证求解（实验模块）：传播到不动点后，对首个 UNKNOWN 格二值试推。
// 一侧矛盾 → 反证成立，另一侧的值被强制；这不算猜，算「无猜可解」的有界证明。
// 两侧都活 → 必须猜，按无猜口径失败（ambiguous）。
// 本模块不进 oracle 默认路径，只用于量化「加不加有界反证」这件事。

import { propagate, UNKNOWN, FILLED, EMPTY } from '../types/nonogram.mjs';

export function refute(puzzle, options = {}) {
  const maxBacktracks = options.maxBacktracks ?? 20;
  const maxMs = options.maxMs ?? 200;
  const deadline = Date.now() + maxMs;
  const total = puzzle.rows * puzzle.cols;

  let backtracks = 0;
  let trials = 0;
  let depth = 0;
  let timedOut = false;
  let budgetOut = false;
  let ambiguous = false;

  const start = options.cells ? Uint8Array.from(options.cells) : new Uint8Array(total);

  const exhausted = () => {
    if (timedOut || Date.now() > deadline) {
      timedOut = true;
      return true;
    }
    if (backtracks > maxBacktracks) {
      budgetOut = true;
      return true;
    }
    return false;
  };

  // 返回 {contradiction} / {solved,cells} / {ambiguous} / {open,cells}(预算耗尽未决)
  const search = (cells) => {
    if (exhausted()) return { open: true };
    const res = propagate(puzzle, { cells });
    if (res.contradiction) return { contradiction: true };
    if (res.solved) return { solved: true, cells: res.cells };
    if (exhausted()) return { open: true };

    const idx = res.cells.indexOf(UNKNOWN);
    if (idx < 0) return { solved: true, cells: res.cells };

    const branches = [];
    for (const value of [FILLED, EMPTY]) {
      trials++;
      const trial = Uint8Array.from(res.cells);
      trial[idx] = value;
      const attempt = propagate(puzzle, { cells: trial });
      if (attempt.contradiction) {
        backtracks++;
        branches.push({ contradiction: true });
        continue;
      }
      branches.push(search(trial));
      if (timedOut || budgetOut) break;
    }

    if (timedOut || budgetOut) return { open: true };

    const alive = branches.filter((b) => !b.contradiction);
    if (!alive.length) return { contradiction: true };
    if (alive.length > 1) {
      // 两个值都不矛盾：这一步必须猜，无猜不成立
      ambiguous = true;
      return { ambiguous: true };
    }
    const one = alive[0];
    depth++;
    if (one.solved) return one;
    if (one.ambiguous || one.open) return one;
    return { contradiction: true };
  };

  const out = search(start);

  return {
    solved: Boolean(out.solved),
    cells: out.solved ? out.cells : null,
    backtracks,
    trials,
    depth,
    ambiguous,
    timedOut,
    budgetOut,
    unknown: out.solved ? 0 : unknownOf(out.cells ?? start),
  };
}

function unknownOf(cells) {
  let n = 0;
  for (const v of cells) if (v === UNKNOWN) n++;
  return n;
}
