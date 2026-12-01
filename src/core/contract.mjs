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
  return adapter;
}
