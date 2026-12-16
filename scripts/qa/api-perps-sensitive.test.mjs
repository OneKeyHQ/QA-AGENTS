import assert from 'node:assert/strict';
import test from 'node:test';
import { extract, reviewed } from './perps-client-fixture.mjs';

export const displayName = '合约充值与签名 · 客户端离线回归';

// Related to Apifox 7642511 / 7647825. Exercise reviewed app methods only.
// No cloud script, app entrypoint, decorators, DB, signing library or real transport.
const services = 'kit-bg/src/services/';
const walletFile = services + 'ServiceHyperLiquid/ServiceHyperliquidWallet.ts';
const depositFile = services + 'ServiceUnifoldDeposit.ts';

const [wallet, deposit] = await Promise.all([
  reviewed(['class Subject {', extract(walletFile, {
    className: 'WalletHyperliquidOnekey',
    methods: ['getAddress', 'signTypedData', 'getTempSignatureAndClear'],
  }), '}'], '3547ac0253d52d7d5783169991f9e50c7566fedd3b37b9f9aaf16abfc5400fcd'),
  reviewed([
    extract('shared/src/utils/unifoldDepositUtils.ts', { functions: ['assertUnifoldEchoMatches'] }),
    extract(depositFile, { functions: ['isRecord', 'isNonEmptyString', 'isValidDepositWallet', 'sanitizeDepositAddressResult'] }),
    'class Subject {', extract(depositFile, {
      className: 'ServiceUnifoldDeposit',
      methods: ['requestUnifold', 'getActivationStatus', 'assertRecipientIsActivePerpsAccount',
        'assertHyperCoreRecipientIsNotSanctioned', 'createDepositAddress'],
    }), '}',
  ], '9ab9654207dc93cd3d85829d17ca1c5a9247424196769e4eaa2530295f644b56'),
]);

class LocalError extends Error {
  constructor({ message, code, autoToast }) {
    super(message);
    this.code = code;
    this.autoToast = autoToast;
  }
}

const domain = { name: 'Offline', version: '1', chainId: 1337, verifyingContract: 'fixture-contract' };
const types = { OfflineMessage: [{ name: 'nonce', type: 'uint256' }] };
const message = { nonce: 1 };
const account = { accountId: 'fixture-account', networkId: 'evm--42161' };

function signingClient(reply, address = 'fixture-signer') {
  const requests = [];
  const client = wallet.create({
    OneKeyLocalError: LocalError,
    EMessageTypesEth: { TYPED_DATA_V4: 'TYPED_DATA_V4' },
    PERPS_NETWORK_ID: account.networkId,
    ETranslations: { global_unknown_error: 'invalid-response' },
    appLocale: { intl: { formatMessage: ({ id }) => id } },
  });
  client.accountId = account.accountId;
  client.backgroundApi = {
    serviceAccount: { getAccount: async input => {
      assert.deepEqual(structuredClone(input), account);
      return { address };
    } },
    serviceSend: { signMessage: async input => {
      requests.push(structuredClone(input));
      if (reply instanceof Error) throw reply;
      return reply;
    } },
  };
  return { requests, run: () => client.signTypedData(domain, types, message), take: () => client.getTempSignatureAndClear() };
}

const signingTest = (name, fn) => test('Perps 签名离线 · ' + name, { skip: wallet.skip }, fn);
signingTest('账户、网络、签名前数据与确认内容一致，模拟结果只能读取一次', async () => {
  const { run, take, requests } = signingClient('stub-result');
  assert.equal(await run(), 'stub-result');
  assert.equal(requests.length, 1);
  const { unsignedMessage, ...context } = requests[0];
  assert.deepEqual(context, { ...account, useNonBlockingKdf: true });
  assert.equal(unsignedMessage.type, 'TYPED_DATA_V4');
  assert.deepEqual(unsignedMessage.payload, ['fixture-signer', unsignedMessage.message]);
  assert.deepEqual(JSON.parse(unsignedMessage.message), {
    primaryType: 'OfflineMessage', domain, message,
    types: { ...types, EIP712Domain: [
      { name: 'name', type: 'string' }, { name: 'version', type: 'string' },
      { name: 'chainId', type: 'uint256' }, { name: 'verifyingContract', type: 'address' },
    ] },
  });
  assert.deepEqual(structuredClone(take()), { value: message, signatureHex: 'stub-result', signerAddress: 'fixture-signer' });
  assert.equal(take(), undefined);
});

signingTest('账户地址缺失时不进入签名服务', async () => {
  const { run, take, requests } = signingClient('unexpected', '');
  await assert.rejects(run(), /Failed to get address/);
  assert.equal(requests.length, 0);
  assert.equal(take(), undefined);
});

signingTest('取消时原样传递异常，不重试也不缓存结果', async () => {
  const cancelled = new Error('cancelled');
  const { run, take, requests } = signingClient(cancelled);
  await assert.rejects(run(), error => error === cancelled);
  assert.equal(requests.length, 1);
  assert.equal(take(), undefined);
});

signingTest('空签名或错误类型不能记作成功', async () => {
  for (const reply of ['', undefined, null, false, { result: 'stub' }]) {
    const { run, take, requests } = signingClient(reply);
    await assert.rejects(run(), /invalid-response/);
    assert.equal(requests.length, 1);
    assert.equal(take(), undefined);
  }
});

// Synthetic identifiers only. Neither API call below leaves the mocked client.
const target = {
  recipientAddress: 'fixture-recipient', destinationChainType: 'ethereum',
  destinationChainId: '1337', destinationTokenAddress: 'fixture-token',
};
const accepted = {
  sessionId: 'fixture-session', depositAddress: 'fixture-address', depositWalletId: 'fixture-wallet',
  sourceChainType: 'ethereum', wallets: [{ chainType: 'ethereum', address: 'fixture-address', isPrimary: true }],
  echo: { ...target, recipientAddress: target.recipientAddress.toUpperCase() },
};

function depositClient({ changeAt = Infinity, activation = { isSanctioned: false }, result = accepted, code = 0 } = {}) {
  const calls = [];
  let reads = 0;
  const client = deposit.create({
    OneKeyError: LocalError, EServiceEndpointEnum: { Wallet: 'wallet' },
    UNIFOLD_HYPERCORE_CHAIN_ID: '1337',
    UNIFOLD_ERROR_CODE_LOCAL_RECIPIENT_MISMATCH: 914101,
    UNIFOLD_ERROR_CODE_LOCAL_RECIPIENT_SANCTIONED: 914102,
    UNIFOLD_ERROR_CODE_LOCAL_ACTIVATION_UNAVAILABLE: 914103,
    UNIFOLD_ERROR_CODE_LOCAL_INVALID_DEPOSIT_ADDRESS_RESPONSE: 914104,
    perpsUnifoldActiveRecipientAtom: {
      get: async () => ({ accountAddress: ++reads >= changeAt ? 'other-account' : target.recipientAddress }),
    },
  });
  client.getClient = async service => {
    assert.equal(service, 'wallet');
    return {
      async get(url, config) {
        calls.push(structuredClone({ method: 'get', url, config }));
        if (activation instanceof Error) throw activation;
        return { data: { code: 0, data: activation } };
      },
      async post(url, body, config) {
        calls.push(structuredClone({ method: 'post', url, body, config }));
        return { data: { code, data: structuredClone(result) } };
      },
    };
  };
  return { calls, run: () => client.createDepositAddress({ ...target }) };
}

const depositTest = (name, fn) => test('Perps 充值离线 · ' + name, { skip: deposit.skip }, fn);
depositTest('先核对收款人资格，再传递原目标，并校验成功回显', async () => {
  const { calls, run } = depositClient();
  assert.deepEqual(structuredClone(await run()), accepted);
  assert.deepEqual(calls, [
    { method: 'get', url: '/wallet/v1/perp/unifold/activation-status',
      config: { autoHandleError: false, params: { recipientAddress: target.recipientAddress } } },
    { method: 'post', url: '/wallet/v1/perp/unifold/deposit-address',
      body: target, config: { autoHandleError: false, params: undefined } },
  ]);
});

depositTest('请求前、资格检查后、地址返回后切换账户，均不接受旧结果', async () => {
  for (const changeAt of [1, 2, 3]) {
    const { calls, run } = depositClient({ changeAt });
    await assert.rejects(run(), { code: 914101, autoToast: false });
    assert.deepEqual(calls.map(c => c.method), ['get', 'post'].slice(0, changeAt - 1));
  }
});

depositTest('资格检查受限、数据残缺或服务不可用时不申请地址', async () => {
  for (const [activation, error] of [
    [{ isSanctioned: true }, { code: 914102 }],
    [null, { message: 'Unifold activation status unavailable' }],
    [{ isSanctioned: 'false' }, { message: 'Unifold activation status unavailable' }],
    [new Error('unavailable'), { code: 914103 }],
  ]) {
    const { calls, run } = depositClient({ activation });
    await assert.rejects(run(), { ...error, autoToast: false });
    assert.deepEqual(calls.map(c => c.method), ['get']);
  }
});

depositTest('逐个篡改收款人、链类型、链 ID 或代币时拒绝对应回显', async () => {
  for (const key of Object.keys(target)) {
    const result = { ...accepted, echo: { ...accepted.echo, [key]: 'mismatch' } };
    const { calls, run } = depositClient({ result });
    await assert.rejects(run(), { code: 914104, message: 'Unifold deposit-address echo mismatch' });
    assert.equal(calls.length, 2);
  }
});

depositTest('空地址、无效钱包与非零业务码不产生可用结果或自动补发', async () => {
  for (const patch of [{ depositAddress: ' ' }, { sessionId: null }, { wallets: [{}] }, { echo: null }]) {
    const { calls, run } = depositClient({ result: { ...accepted, ...patch } });
    await assert.rejects(run(), { code: 914104, message: 'Invalid Unifold deposit-address response' });
    assert.equal(calls.length, 2);
  }
  const { calls, run } = depositClient({ code: 14101 });
  await assert.rejects(run(), { code: 14101, autoToast: false });
  assert.equal(calls.length, 2);
});
