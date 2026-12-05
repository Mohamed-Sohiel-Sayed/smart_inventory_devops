// Numbers too large for the database. PostgreSQL stores quantities and ids as INTEGER
// (at most 2,147,483,647); the app must refuse larger values with 400, not fail with 500.
// The unit tests can't see this: their fake database has no such limit.
const test = require('node:test');
const assert = require('node:assert');
const { api, uniqueName } = require('./helpers');

test('a quantity too large for the database is refused with 400, not a server error', async (t) => {
  const res = await api('POST', '/api/items', { name: uniqueName('big'), quantity: 3_000_000_000 });
  if (res.status === 201) t.after(() => api('DELETE', `/api/items/${res.body.id}`));
  assert.strictEqual(res.status, 400);
});

test('an item id too large for the database is refused with 400, not a server error', async () => {
  const res = await api('DELETE', '/api/items/99999999999');
  assert.strictEqual(res.status, 400);
});
