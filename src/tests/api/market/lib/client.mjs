import { requestJson } from '../../swap/lib/http.mjs';
import { isTimeoutError } from '../../swap/lib/skip.mjs';
import { MarketSkipError } from '../data/fixtures.mjs';
import { marketHeaders } from './config.mjs';

const SKIP_HTTP = new Set([403, 502, 503, 504]);

function payloadMessage(json, text) {
  if (!json || typeof json !== 'object') return String(text || '').slice(0, 200);
  return [json.message, json.errorMessage, json.msg, typeof json.data === 'string' ? json.data : '']
    .filter(Boolean)
    .join(' ')
    .slice(0, 240);
}

export function unwrapData(json) {
  if (json == null) throw new Error('empty json body');
  if (json.code !== undefined && json.code !== 0 && json.code !== '0') {
    throw new Error(`code=${json.code} ${payloadMessage(json)}`);
  }
  return json.data;
}

export async function requestMarket(ctx, spec) {
  const method = spec.method || 'GET';
  let response;
  try {
    response = await requestJson({
      baseUrl: ctx.baseUrl,
      method,
      path: spec.path,
      query: spec.query,
      body: spec.body,
      headers: marketHeaders(),
      timeoutMs: ctx.timeoutMs,
    });
  } catch (err) {
    if (isTimeoutError(err)) {
      return { status: 'skipped', reason: 'timeout', detail: err.message };
    }
    throw err;
  }

  if (SKIP_HTTP.has(Number(response.status))) {
    return {
      status: 'skipped',
      reason: `HTTP ${response.status}`,
      detail: payloadMessage(response.json, response.text) || 'upstream/cloudflare',
    };
  }

  if (response.status !== 200) {
    throw new Error(`HTTP ${response.status} ${payloadMessage(response.json, response.text)}`);
  }

  const data = unwrapData(response.json);
  if (typeof spec.assert === 'function') {
    try {
      spec.assert(data, response.json);
    } catch (err) {
      if (err instanceof MarketSkipError || err?.skip) {
        return { status: 'skipped', reason: 'skip', detail: err.message };
      }
      throw err;
    }
  } else if (data == null) {
    throw new Error('data is null');
  }

  const extra = typeof spec.detail === 'function' ? spec.detail(data, response.json) : '';
  return {
    status: 'passed',
    reason: 'ok',
    detail: extra || `${method} ${spec.path} env=${ctx.env}`,
  };
}
