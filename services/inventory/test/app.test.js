// Unit tests for the inventory service. They run the real app (app.js) against an
// in-memory fake database, so no PostgreSQL is needed. Run with: npm test
const { test } = require('node:test');
const assert = require('node:assert');
const { createApp, parseInteger, csvCell } = require('../app');
const { createMetrics } = require('../metrics');
const { createFakeDb } = require('./fake-db');

const SAMPLE = [
  { id: 1, name: 'Laptop', quantity: 12, threshold: 5 },
  { id: 2, name: 'Monitor', quantity: 3, threshold: 4 },
];

// Starts the app on a random free port and returns helpers to call it.
// The server is closed automatically when the test ends.
async function start(t, { items = SAMPLE, initialized = true } = {}) {
  const db = createFakeDb({ items });
  const app = createApp({ db, isInitialized: () => initialized, metrics: createMetrics('inventory') });
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;

  async function call(method, path, body) {
    const res = await fetch(base + path, {
      method,
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let parsed = text;
    try { parsed = JSON.parse(text); } catch { /* not JSON */ }
    return { status: res.status, body: parsed, headers: res.headers };
  }
  return { db, call };
}

// ---- Health and readiness ---------------------------------------------------

test('GET /health is always ok', async (t) => {
  const { call } = await start(t, { initialized: false });
  const res = await call('GET', '/health');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.status, 'ok');
});

test('GET /ready is 503 until the database is initialized', async (t) => {
  const { call } = await start(t, { initialized: false });
  assert.strictEqual((await call('GET', '/ready')).status, 503);
});

test('GET /ready is 200 when the database answers, 503 when it does not', async (t) => {
  const { db, call } = await start(t);
  assert.strictEqual((await call('GET', '/ready')).status, 200);
  db.state.pingFails = true;
  assert.strictEqual((await call('GET', '/ready')).status, 503);
});

// ---- Items ------------------------------------------------------------------

test('GET /items lists all items', async (t) => {
  const { call } = await start(t);
  const res = await call('GET', '/items');
  assert.strictEqual(res.status, 200);
  assert.deepStrictEqual(res.body.map((i) => i.name), ['Laptop', 'Monitor']);
});

test('GET /items/low lists only items at or below their minimum', async (t) => {
  const { call } = await start(t);
  const res = await call('GET', '/items/low');
  assert.deepStrictEqual(res.body.map((i) => i.name), ['Monitor']);
});

test('POST /items creates an item and records its starting stock', async (t) => {
  const { db, call } = await start(t);
  const res = await call('POST', '/items', { name: 'Desk', quantity: 7, threshold: 2 });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.name, 'Desk');
  assert.strictEqual(res.body.quantity, 7);
  assert.strictEqual(res.body.threshold, 2);
  const movement = db.state.movements.find((m) => m.item_id === res.body.id);
  assert.deepStrictEqual([movement.delta, movement.quantity_after, movement.reason], [7, 7, 'created']);
});

test('POST /items uses defaults: quantity 0, threshold 5, and no movement', async (t) => {
  const { db, call } = await start(t);
  const res = await call('POST', '/items', { name: 'Chair' });
  assert.strictEqual(res.status, 201);
  assert.strictEqual(res.body.quantity, 0);
  assert.strictEqual(res.body.threshold, 5);
  assert.strictEqual(db.state.movements.length, 0);
});

test('POST /items rejects a missing or blank name', async (t) => {
  const { call } = await start(t);
  assert.strictEqual((await call('POST', '/items', {})).status, 400);
  assert.strictEqual((await call('POST', '/items', { name: '   ' })).status, 400);
});

test('POST /items rejects negative or non-whole quantities and thresholds', async (t) => {
  const { call } = await start(t);
  for (const body of [
    { name: 'X', quantity: -1 },
    { name: 'X', quantity: 1.5 },
    { name: 'X', quantity: 'abc' },
    { name: 'X', threshold: -2 },
  ]) {
    assert.strictEqual((await call('POST', '/items', body)).status, 400, JSON.stringify(body));
  }
});

// ---- Stock adjustments ------------------------------------------------------

test('adjusting by -1 lowers the quantity and records the movement', async (t) => {
  const { db, call } = await start(t);
  const res = await call('POST', '/items/1/adjust', { delta: -1 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.quantity, 11);
  assert.deepStrictEqual(
    db.state.movements.map((m) => [m.item_id, m.delta, m.quantity_after, m.reason]),
    [[1, -1, 11, 'adjustment']]
  );
});

test('adjusting stores an optional reason', async (t) => {
  const { db, call } = await start(t);
  await call('POST', '/items/1/adjust', { delta: 10, reason: 'restock from supplier' });
  assert.strictEqual(db.state.movements[0].reason, 'restock from supplier');
});

test('stock never goes below 0, and the movement records the real change', async (t) => {
  const { db, call } = await start(t);
  const res = await call('POST', '/items/1/adjust', { delta: -1000 });
  assert.strictEqual(res.body.quantity, 0);
  assert.strictEqual(db.state.movements[0].delta, -12); // only 12 were actually removed
});

test('no movement is recorded when nothing changes (already at 0)', async (t) => {
  const { db, call } = await start(t, { items: [{ id: 1, name: 'Empty', quantity: 0, threshold: 5 }] });
  const res = await call('POST', '/items/1/adjust', { delta: -5 });
  assert.strictEqual(res.status, 200);
  assert.strictEqual(db.state.movements.length, 0);
});

test('adjusting an item that does not exist returns 404', async (t) => {
  const { call } = await start(t);
  assert.strictEqual((await call('POST', '/items/999999/adjust', { delta: 1 })).status, 404);
});

test('adjusting with an invalid id returns 400, not a server error', async (t) => {
  const { call } = await start(t);
  assert.strictEqual((await call('POST', '/items/abc/adjust', { delta: 1 })).status, 400);
});

test('adjusting with an invalid delta returns 400', async (t) => {
  const { call } = await start(t);
  for (const delta of ['abc', 1.5, 0, null, undefined, true]) {
    const res = await call('POST', '/items/1/adjust', delta === undefined ? {} : { delta });
    assert.strictEqual(res.status, 400, `delta ${JSON.stringify(delta)}`);
  }
});

// ---- Delete -----------------------------------------------------------------

test('DELETE removes an item (204), then 404 for the same id', async (t) => {
  const { call } = await start(t);
  assert.strictEqual((await call('DELETE', '/items/1')).status, 204);
  assert.strictEqual((await call('DELETE', '/items/1')).status, 404);
  const names = (await call('GET', '/items')).body.map((i) => i.name);
  assert.ok(!names.includes('Laptop'));
});

test('DELETE with an invalid id returns 400', async (t) => {
  const { call } = await start(t);
  assert.strictEqual((await call('DELETE', '/items/abc')).status, 400);
});

// ---- Reports ----------------------------------------------------------------

test('GET /reports/summary returns totals, low stock and recent movements', async (t) => {
  const { call } = await start(t);
  await call('POST', '/items/1/adjust', { delta: 5 });
  await call('POST', '/items/1/adjust', { delta: -2 });
  const res = await call('GET', '/reports/summary');
  assert.strictEqual(res.status, 200);
  assert.strictEqual(res.body.totalItems, 2);
  assert.strictEqual(res.body.totalUnits, 15 + 3);
  assert.strictEqual(res.body.lowStockCount, 1);
  assert.deepStrictEqual(res.body.lowStock.map((i) => i.name), ['Monitor']);
  assert.deepStrictEqual(res.body.last24Hours, { movements: 2, unitsIn: 5, unitsOut: 2 });
  assert.strictEqual(res.body.recentMovements[0].delta, -2); // newest first
  assert.strictEqual(res.body.recentMovements[0].item_name, 'Laptop');
});

test('GET /reports/movements.csv returns a CSV download', async (t) => {
  const { call } = await start(t);
  await call('POST', '/items/1/adjust', { delta: -1, reason: 'sold, "rush" order' });
  const res = await call('GET', '/reports/movements.csv');
  assert.strictEqual(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(res.headers.get('content-disposition'), /attachment/);
  const lines = res.body.trim().split('\n');
  assert.strictEqual(lines[0], 'id,item_id,item_name,delta,quantity_after,reason,created_at');
  assert.match(lines[1], /^1,1,Laptop,-1,11,"sold, ""rush"" order",\d{4}-/);
});

// ---- Metrics ----------------------------------------------------------------

test('GET /metrics exposes request counts and stock numbers for Prometheus', async (t) => {
  const { call } = await start(t);
  await call('GET', '/items');
  const res = await call('GET', '/metrics');
  assert.strictEqual(res.status, 200);
  assert.match(res.body, /http_requests_total\{.*route="\/items".*\} 1/);
  assert.match(res.body, /inventory_low_stock_items\{service="inventory"\} 1/);
  assert.match(res.body, /inventory_items_total\{service="inventory"\} 2/);
});

// ---- Small helpers ----------------------------------------------------------

test('parseInteger accepts whole numbers only', () => {
  assert.strictEqual(parseInteger(5), 5);
  assert.strictEqual(parseInteger('-3'), -3);
  for (const bad of [1.5, '1.5', 'abc', '', true, null, undefined, '5abc']) {
    assert.strictEqual(parseInteger(bad), null, JSON.stringify(bad));
  }
});

test('csvCell quotes special characters and neutralizes formulas', () => {
  assert.strictEqual(csvCell('plain'), 'plain');
  assert.strictEqual(csvCell('a,b'), '"a,b"');
  assert.strictEqual(csvCell('say "hi"'), '"say ""hi"""');
  assert.strictEqual(csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.strictEqual(csvCell(-5), '-5'); // negative numbers stay numbers
  assert.strictEqual(csvCell(null), '');
});
