// ServiceUnifoldDeposit.getActivationStatus / listDepositExecutions. Only the
// user's public EVM watch address (also in defi-rules, Morpho USDC) is queried.
import { recipientAddress } from './perps-recipient.mjs';
import { define, object, text, count, decimal, failed, passed, empty } from './checks.mjs';

const recipient = { recipientAddress };
const sameRecipient = (address, query) => text(address) &&
  address.toLowerCase() === query.recipientAddress.toLowerCase();

function activation(data, query) {
  if (!object(data) || !['userExists', 'sponsored', 'isSanctioned'].every(k => typeof data[k] === 'boolean')) {
    return failed('充值激活状态的账户、赞助或受限标记缺失或类型异常');
  }
  if (!decimal(data.activationFee)) return failed('充值激活费用须为非负十进制字符串');
  if ('recipientAddress' in data && !sameRecipient(data.recipientAddress, query)) {
    return failed('充值激活状态回显了其他收款人');
  }
  return passed('已核对激活状态字段和费用格式，仅验证查询结果');
}

// Contract v1.1: the four fields below are required. Missing optional amounts
// do not mean zero. Never coerce base units to floating-point numbers.
const terminalByStatus = new Map([
  ['waiting', false], ['pending', false], ['delayed', false],
  ['succeeded', true], ['failed', true], ['refunded', true],
]);
const units = value => typeof value === 'string' && /^\d+$/.test(value);
const precision = value => count(value) && value <= 255;
const optionalFields = {
  sourceTokenDecimals: precision, destinationTokenDecimals: precision,
  sourceAmountBaseUnit: units, destinationAmountBaseUnit: units,
  sourceAmountUsd: decimal, destinationAmountUsd: decimal,
  transactionHash: text, createdAt: value => text(value) || Number.isFinite(value),
};

function executions(data, query) {
  const rows = Array.isArray(data) ? data : data.data;
  if (!Array.isArray(rows)) return failed('充值记录缺少执行列表');
  if ('recipientAddress' in data && !sameRecipient(data.recipientAddress, query)) {
    return failed('充值记录列表与请求收款人不符');
  }
  if (!rows.length) return empty('Unifold 执行记录为空');
  const seen = new Set();
  for (const [index, row] of rows.entries()) {
    const invalid = reason => failed('第 ' + (index + 1) + ' 条充值记录' + reason);
    if (!object(row) || !text(row.executionId) || seen.has(row.executionId)) return invalid('编号缺失或重复');
    seen.add(row.executionId);
    if (row.recipientAddress != null && !sameRecipient(row.recipientAddress, query)) return invalid('对应其他收款人');
    if (!terminalByStatus.has(row.status) || row.terminal !== terminalByStatus.get(row.status)) {
      return invalid('状态无效或与 terminal 标记矛盾');
    }
    if (!Array.isArray(row.destinationTransactionHashes) || !row.destinationTransactionHashes.every(text)) {
      return invalid('的目标交易哈希列表异常');
    }
    for (const [key, check] of Object.entries(optionalFields)) {
      if (row[key] != null && !check(row[key])) return invalid('的 ' + key + ' 格式异常');
    }
  }
  return passed('已核对充值记录标识、状态、哈希列表及已返回的收款人和金额');
}

export const cases = [
  define('API-PERPS-014', 'perps', 'Unifold · 收款账户激活状态', '/wallet/v1/perp/unifold/activation-status',
    recipient, 7642511, activation),
  define('API-PERPS-015', 'perps', 'Unifold · 执行记录与终态', '/wallet/v1/perp/unifold/deposit-executions',
    recipient, 7642511, executions),
];
