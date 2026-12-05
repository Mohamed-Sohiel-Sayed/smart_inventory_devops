// The deployed app answers on every route a user (or the dashboard) needs.
const test = require('node:test');
const assert = require('node:assert');
const { api } = require('./helpers');

test('the dashboard page is served', async () => {
  const res = await api('GET', '/');
  assert.strictEqual(res.status, 200);
  assert.match(res.text, /Smart Inventory/);
});

test('the inventory service answers through Nginx', async () => {
  const res = await api('GET', '/api/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.status, 'ok');
});

test('the alert service answers with open alerts and history', async () => {
  const res = await api('GET', '/alerts');
  assert.strictEqual(res.status, 200);
  assert.ok(Array.isArray(res.body.active));
  assert.ok(Array.isArray(res.body.history));
});

test('metrics are not reachable from outside the cluster', async () => {
  const res = await api('GET', '/api/metrics');
  assert.strictEqual(res.status, 404);
});
