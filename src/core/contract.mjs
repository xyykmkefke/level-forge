// 类型适配层契约：三种谜题必须实现同一组方法，oracle 与门禁只认这套接口。

export const ADAPTER_METHODS = Object.freeze([
  'generate', // ({seed, size, options}) => { puzzle, solution }
  'propagate', // (puzzle, {cells}) => { cells, solved, unknown, rounds, firstStepRatio, contradiction }
  'countSolutions', // (puzzle, {limit, nodeCap}) => { count, nodes, exhausted }
  'minimize', // (puzzle, solution) => { puzzle, removed, attempts, stillUnique, stillNoGuess }
  'metrics', // (puzzle, solution) => { rounds, backtracks, firstStepRatio, ... }
  'packPuzzle', // (puzzle) => 可入 manifest 的纯数据（不得含答案）
  'unpackPuzzle', // (packed) => puzzle
  'fingerprint', // (solution) => string
  'hashSolution', // (solution) => 'sha256:...'
  'render', // (puzzle, {solution}) => { ascii, svg }
]);

export class ContractError extends TypeError {}

// 能力位是枚举，不是布尔：oracle 要按「怎么证」分流，而不是按「有没有」。
export const UNIQUENESS_MODES = Object.freeze(['propagate', 'solver-count', 'plan-count', 'bounded-multi']);
export const MINIMIZE_MODES = Object.freeze(['clue-deletion', 'not-applicable', 'none']);

export function assertCapabilities(caps, type) {
  if (!caps) return;
  if (!UNIQUENESS_MODES.includes(caps.uniqueness)) {
    throw new ContractError(`${type}: capabilities.uniqueness 必须是 ${UNIQUENESS_MODES.join('|')}`);
  }
  if (typeof caps.noGuess !== 'boolean') throw new ContractError(`${type}: capabilities.noGuess 必须是布尔`);
  if (caps.noGuess === false && !caps.noGuessReason) throw new ContractError(`${type}: 无猜不成立时必须写 noGuessReason`);
  if (caps.uniqueness === 'bounded-multi' && !(Number.isInteger(caps.maxSolutions) && caps.maxSolutions > 1)) {
    throw new ContractError(`${type}: bounded-multi 必须给出整数 maxSolutions（>1）`);
  }
  if (!MINIMIZE_MODES.includes(caps.minimize)) {
    throw new ContractError(`${type}: capabilities.minimize 必须是 ${MINIMIZE_MODES.join('|')}`);
  }
  if (caps.minimize !== 'clue-deletion' && !caps.minimizeReason) {
    throw new ContractError(`${type}: 不做极小化时必须写 minimizeReason`);
  }
}

export function assertAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object') throw new ContractError('adapter 必须是对象');
  if (typeof adapter.type !== 'string' || !adapter.type) throw new ContractError('adapter.type 缺失');
  for (const name of ADAPTER_METHODS) {
    if (typeof adapter[name] !== 'function') throw new ContractError(`${adapter.type}: 缺少方法 ${name}`);
  }
  if (typeof adapter.rulesetHash !== 'string' || !adapter.rulesetHash.startsWith('sha256:')) {
    throw new ContractError(`${adapter.type}: rulesetHash 必须是 sha256: 前缀`);
  }
  if (typeof adapter.solverVersion !== 'string' || !adapter.solverVersion) {
    throw new ContractError(`${adapter.type}: solverVersion 缺失`);
  }
  assertCapabilities(adapter.capabilities, adapter.type);
  return adapter;
}
