// Shared response envelope for the reviewed Market and Perps GETs.
// The transport validates the HTTP status and supplies the original query snapshot.
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const text = value => typeof value === 'string' && value.trim().length > 0;
export const count = value => Number.isSafeInteger(value) && value >= 0;
export const decimal = value => typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value) && Number.isFinite(Number(value));
export const positive = value => decimal(value) && /[1-9]/.test(value);
export const signedDecimal = value => typeof value === 'string' && decimal(value.startsWith('-') ? value.slice(1) : value);
export const failed = reason => ({ status: 'failed', reason });
export const passed = reason => ({ status: 'passed', reason });
export const empty = (reason = '本次无可核验数据') => ({ status: 'skipped', reason });

export function define(id, module, name, path, query, sourceId, validate) {
  const readQuery = typeof query === 'function' ? query : () => ({ ...query });
  return {
    id, module, name, path, sourceIds: sourceId == null ? [] : [sourceId],
    get query() { return readQuery(); },
    check(body, snapshot = readQuery(), environment) {
      if (Number.isSafeInteger(body?.code) && body.code !== 0) return failed('接口业务码异常，code=' + body.code);
      if (!object(body) || body.code !== 0 || body.error || body.success === false ||
          (!object(body.data) && !Array.isArray(body.data))) {
        return failed('业务码或响应数据结构异常');
      }
      return validate(body.data, snapshot, environment);
    },
  };
}
