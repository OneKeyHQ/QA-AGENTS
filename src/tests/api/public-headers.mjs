import { randomUUID } from 'node:crypto';

export function publicHeaders({ sse = false } = {}) {
  const requestId = randomUUID();
  return {
    accept: sse ? 'text/event-stream' : 'application/json, text/plain, */*',
    'accept-language': 'zh-CN',
    'cache-control': 'no-cache',
    'x-onekey-hide-asset-details': 'false',
    'x-onekey-instance-id': 'qa-agents-swap-api',
    'x-onekey-request-build-number': '2026103008',
    'x-onekey-request-currency': 'usd',
    'x-onekey-request-device-name': 'OneKey Desktop',
    'x-onekey-request-id': requestId,
    'x-onekey-request-jsbundle-version': '26097516',
    'x-onekey-request-locale': 'zh-cn',
    'x-onekey-request-platform': 'desktop-macosStore',
    'x-onekey-request-theme': 'light',
    'x-onekey-request-version': '6.7.0',
    'x-onekey-wallet-type': 'hd',
    'user-agent':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) OneKeyWallet/6.7.0 Chrome/152.0.7977.130 Electron/44.5.1 Safari/537.36',
  };
}
