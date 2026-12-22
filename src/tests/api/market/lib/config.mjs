import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { clientHeaders as swapClientHeaders } from '../../swap/lib/config.mjs';

loadDotenv({ path: resolve(process.cwd(), '.env') });

export const MARKET_API_ENVS = {
  test: 'https://utility.onekeytest.com',
  prod: 'https://utility.onekeycn.com',
};

export function classifyMarketApiEnv() {
  const host = String(
    process.env.MARKET_API_BASE || process.env.SWAP_API_BASE || MARKET_API_ENVS.test,
  )
    .replace(/\/$/, '')
    .toLowerCase();
  return host.includes('onekeycn.com') ? 'prod' : 'test';
}

export function loadMarketConfig() {
  const env = classifyMarketApiEnv();
  const baseUrl = String(process.env.MARKET_API_BASE || MARKET_API_ENVS[env]).replace(/\/$/, '');
  return {
    env,
    baseUrl,
    timeoutMs: Number(process.env.MARKET_TIMEOUT_MS || process.env.SWAP_TIMEOUT_MS || 45000),
  };
}

export function marketHeaders() {
  return {
    ...swapClientHeaders(),
    'x-onekey-request-device-name': 'OneKey Desktop',
  };
}
