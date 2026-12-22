import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

const file = new URL('../../docs/skills/apifox-testcase-generator/templates/boundary-tests.json', import.meta.url);
const { boundaryTests } = JSON.parse(readFileSync(file, 'utf8'));

// Execute the actual collection script against synthetic contracts, without an API call.
function run(template, contract, status, body, retryAfter) {
  const script = template.event.test.join('\n')
    .replace('"{{contract}}"', () => JSON.stringify(contract));
  assert.doesNotMatch(script, /\{\{/);
  let checks = 0;
  const pm = {
    response: {
      code: status,
      json: () => body,
      headers: { get: name => name === 'Retry-After' ? retryAfter : undefined },
    },
    test(_name, fn) { checks++; fn(); },
    expect(actual) { return { to: { eql: expected => assert.equal(actual, expected) } }; },
  };
  runInNewContext(script, { pm }, { timeout: 500 });
  assert.ok(checks > 0);
}

for (const [key, reason] of [['missingRequiredParam', 'required'], ['invalidParamValue', 'format']]) {
  test(`${key} requires the exact status, code, field and reason`, () => {
    const template = boundaryTests[key];
    const contract = { status: 422, code: 40008, field: 'amount', reason };
    const body = { code: 40008, error: { field: 'amount', reason } };
    run(template, contract, 422, body);
    run(template, { ...contract, status: 200 }, 200, body);
    const unavailable = { message: 'service unavailable' };
    assert.throws(() => run(template, contract, 500, unavailable), assert.AssertionError);
    for (const status of [200, 400, 401, 403, 429, 500]) {
      assert.throws(() => run(template, contract, status, body), assert.AssertionError);
    }
    for (const wrong of [
      { message: 'service unavailable' }, { code: 0, data: {} }, { code: 0, data: [] },
      { error: body.error }, { ...body, code: '40008' }, { ...body, code: 0 },
      { ...body, error: { field: 'network', reason } },
      { ...body, error: { field: 'amount', reason: 'other' } },
    ]) {
      assert.throws(() => run(template, { ...contract, status: 200 }, 200, wrong), assert.AssertionError);
    }
  });
}

test('amount checks distinguish accepted precision from specific rejections', () => {
  const { decimal, ...rejections } = boundaryTests.amountBoundary;
  const contract = { status: 200, code: 0 };
  const accepted = { code: 0, data: { result: true } };
  run(decimal, contract, 200, accepted);
  assert.throws(() => run(decimal, contract, 200, { code: 0, data: {} }), assert.AssertionError);
  for (const [reason, template] of Object.entries(rejections)) {
    const check = body => run(template, { ...contract, reason }, 200, body);
    const rejected = { code: 0, data: { result: false, alerts: [{ code: reason }] } };
    check(rejected);
    assert.throws(() => check(accepted), assert.AssertionError);
    assert.throws(() => check({ ...rejected, code: 500 }), assert.AssertionError);
    assert.throws(() => check({ code: 0, data: { result: false, alerts: [{ code: 'other' }] } }), assert.AssertionError);
  }
});

test('limited requests cannot pass as admitted, and vice versa', () => {
  const { validParamValue, rateLimiting } = boundaryTests;
  const normal = { status: 200, code: 0, field: 'limit', value: 50 };
  const limited = { status: 429, code: 'limited', retryAfterSeconds: true };
  const body = { code: 0, data: { limit: 50 } };
  run(validParamValue, normal, 200, body);
  run(rateLimiting, limited, 429, { code: 'limited' }, '10');
  run(rateLimiting, { status: 200, code: 20344 }, 200, { code: 20344 });
  assert.throws(() => run(validParamValue, normal, 429, { code: 'limited' }), assert.AssertionError);
  assert.throws(() => run(validParamValue, normal, 200, { code: 0, data: {} }), assert.AssertionError);
  assert.throws(() => run(rateLimiting, limited, 200, body), assert.AssertionError);
  assert.throws(() => run(rateLimiting, limited, 429, { code: 'other' }, '10'), assert.AssertionError);
  assert.throws(() => run(rateLimiting, limited, 429, { code: 'limited' }, 'invalid'), assert.AssertionError);
});

test('Retry-After seconds respect the declared inclusive range and allow exact zero', () => {
  const check = (header, retryAfterSeconds = { min: 1, max: 60 }) =>
    run(boundaryTests.rateLimiting, { status: 429, code: 'limited', retryAfterSeconds },
      429, { code: 'limited' }, header);
  for (const value of ['1', '30', '60']) check(value);
  for (const value of ['0', '61', '9007199254740992', undefined, '', '1.5', '-1', '2s']) {
    assert.throws(() => check(value), assert.AssertionError);
  }
  check('0', { min: 0, max: 0 });
  assert.throws(() => check('1', { min: 0, max: 0 }), assert.AssertionError);
  for (const range of [{}, { min: 1 }, { min: 2, max: 1 }, { min: -1, max: 2 },
    { min: 0, max: 1.5 }, { min: 0, max: '2' }, null, 0]) {
    assert.throws(() => check('1', range), assert.AssertionError);
  }
});
