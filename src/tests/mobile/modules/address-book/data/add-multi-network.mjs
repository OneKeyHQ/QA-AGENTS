/** 通用-地址簿-添加地址 §1、§3 + 输入校验 §1–4；仅在新增表单预览。 */

export const ADD_MULTI_NETWORK_CASES = [
  { id: 'MOBILE-ADDR-MULTI-001', name: '地址簿新增：默认值、输入校验与多链切换（不保存）' },
];

// 输入校验 §2 的跨链样本，不使用添加地址 §2 可能已保存的联系人。
export const EVM_ADDRESS = '0x02bA7fd1b0aCdd0E4F8c6DA7C4bA8Fd7F963bA50';
export const VALID_NAME = '123456789012345678901234';
export const INVALID_NAMES = [
  { label: '25 字符', value: `${VALID_NAME}5`, error: 'tooLong' },
  { label: '清空', value: '', error: 'required' },
  { label: '纯空格', value: '    ', error: 'required' },
];

export const MULTI_NETWORK_ENTRIES = [
  { network: 'Bitcoin', memo: false, invalid: EVM_ADDRESS },
  { network: 'Ethereum', memo: false, invalid: 'onekeyqa' },
  { network: 'Solana' },
  { network: 'Cosmos', memo: true },
  { network: 'XRP Ledger', memo: true },
];
