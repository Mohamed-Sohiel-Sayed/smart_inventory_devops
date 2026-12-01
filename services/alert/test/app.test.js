// Unit tests for the alert service's HTTP endpoints, using an in-memory state.
const { test } = require('node:test');
const assert = require('node:assert');
const { createApp } = require('../app');
const { createMetrics } = require('../metrics');

async function start(t, { state, ready = true }) {
  const app = createApp({ state, isReady: () => ready, metrics: createMetrics('alert') });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return async (path) => {
    const res = await fetch(base + path);
    const text = await res.text();
    let body = text;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body };
  };
}

const alert = { itemId: 4, name: 'Monitor', quantity: 3, threshold: 4, raisedAt: '2026-12-01T10:00:00.000Z' };

test('GET /alerts returns open alerts and history, in the shape the dashboard expects', async (t) => {
  const state = { active: new Map([[4, alert]]), history: [{ ...alert, event: 'LOW_STOCK' }] };
  const get = await start(t, { state });
  const res = await get('/alerts');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.active, [alert]);
  assert.strictEqual(res.body.history[0].event, 'LOW_STOCK');
});

test('GET /health is ok; GET /ready follows the readiness check', async (t) => {
  const state = { active: new Map(), history: [] };
  const ready = await start(t, { state, ready: true });
  assert.strictEqual((await ready('/health')).status, 200);
  assert.strictEqual((await ready('/ready')).status, 200);
  const notReady = await start(t, { state, ready: false });
  assert.strictEqual((await notReady('/ready')).status, 503);
});

test('GET /metrics reports the number of open alerts', async (t) => {
  const state = { active: new Map([[4, alert]]), history: [] };
  const get = await start(t, { state });
  const res = await get('/metrics');
  assert.strictEqual(res.status, 200);
  assert.match(res.body, /alerts_active\{service="alert"\} 1/);
});
