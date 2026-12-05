// The main user journey against the real database: create, list, adjust, report, delete.
const test = require('node:test');
const assert = require('node:assert');
const { api, uniqueName, createTestItem } = require('./helpers');

test('a new item is listed with its stock', async (t) => {
  const item = await createTestItem(t, { label: 'list', quantity: 7, threshold: 3 });
  const res = await api('GET', '/api/items');
  assert.strictEqual(res.status, 200);
  const listed = res.body.find((i) => i.id === item.id);
  assert.ok(listed, 'the new item is in the list');
  assert.strictEqual(listed.quantity, 7);
});

test('adjusting stock changes the quantity and is recorded in the history', async (t) => {
  const item = await createTestItem(t, { label: 'adjust', quantity: 10 });
  assert.strictEqual((await api('POST', `/api/items/${item.id}/adjust`, { delta: 5 })).body.quantity, 15);
  assert.strictEqual((await api('POST', `/api/items/${item.id}/adjust`, { delta: -3 })).body.quantity, 12);

  const csv = await api('GET', '/api/reports/movements.csv');
  assert.strictEqual(csv.status, 200);
  assert.ok(csv.text.includes(item.name), 'the movements appear in the CSV report');
});

test('an item at or below its minimum is listed as low stock, and leaves the list when restocked', async (t) => {
  const item = await createTestItem(t, { label: 'low', quantity: 2, threshold: 5 });
  let low = await api('GET', '/api/items/low');
  assert.ok(low.body.some((i) => i.id === item.id), 'listed as low stock');

  await api('POST', `/api/items/${item.id}/adjust`, { delta: 10 });
  low = await api('GET', '/api/items/low');
  assert.ok(!low.body.some((i) => i.id === item.id), 'no longer low after restocking');
});

test('deleting an item removes it; deleting it again returns 404', async () => {
  const created = await api('POST', '/api/items', { name: uniqueName('delete'), quantity: 1, threshold: 0 });
  assert.strictEqual(created.status, 201);
  assert.strictEqual((await api('DELETE', `/api/items/${created.body.id}`)).status, 204);
  assert.strictEqual((await api('DELETE', `/api/items/${created.body.id}`)).status, 404);
});

test('item names follow the naming rules', async () => {
  assert.strictEqual((await api('POST', '/api/items', { name: '12345' })).status, 400);
  assert.strictEqual((await api('POST', '/api/items', { name: 'Mouse@123' })).status, 400);
});

test('a name that differs only in letter case is refused as a duplicate', async (t) => {
  const item = await createTestItem(t, { label: 'dup' });
  const res = await api('POST', '/api/items', { name: item.name.toUpperCase() });
  assert.strictEqual(res.status, 409);
});
