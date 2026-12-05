// In-memory stand-in for the database, used only by the tests.
// It answers the exact SQL statements app.js sends, so the tests can check the app's
// logic (validation, status codes, movement records, reports) without PostgreSQL.
// If you add a new query to app.js, add a matching branch here.

function createFakeDb({ items = [] } = {}) {
  const state = {
    items: items.map((i) => ({ ...i })),
    movements: [],
    nextItemId: Math.max(0, ...items.map((i) => i.id)) + 1,
    nextMovementId: 1,
    pingFails: false,
  };

  const findItem = (id) => state.items.find((i) => i.id === Number(id));
  const isLow = (i) => i.threshold > 0 && i.quantity <= i.threshold;
  const withName = (m) => ({ ...m, item_name: findItem(m.item_id).name });

  async function query(text, params = []) {
    const sql = text.replace(/\s+/g, ' ').trim();

    if (sql === 'SELECT * FROM items ORDER BY id') return { rows: [...state.items] };
    if (sql === 'SELECT * FROM items WHERE threshold > 0 AND quantity <= threshold ORDER BY id') {
      return { rows: state.items.filter(isLow) };
    }
    if (sql.startsWith('SELECT * FROM items WHERE threshold > 0 AND quantity <= threshold ORDER BY quantity - threshold')) {
      return {
        rows: state.items.filter(isLow)
          .sort((a, b) => (a.quantity - a.threshold) - (b.quantity - b.threshold) || a.id - b.id),
      };
    }
    if (sql === 'SELECT COUNT(*)::int AS n FROM items') return { rows: [{ n: state.items.length }] };
    if (sql === 'SELECT COUNT(*)::int AS n FROM items WHERE threshold > 0 AND quantity <= threshold') {
      return { rows: [{ n: state.items.filter(isLow).length }] };
    }
    if (sql === 'SELECT id FROM items WHERE LOWER(name) = LOWER($1)') {
      const wanted = params[0].toLowerCase();
      return { rows: state.items.filter((i) => i.name.toLowerCase() === wanted).map((i) => ({ id: i.id })) };
    }
    if (sql.startsWith('INSERT INTO items')) {
      const item = { id: state.nextItemId++, name: params[0], quantity: params[1], threshold: params[2] };
      state.items.push(item);
      return { rows: [{ ...item }] };
    }
    if (sql.startsWith('INSERT INTO stock_movements')) {
      state.movements.push({
        id: state.nextMovementId++, item_id: params[0], delta: params[1],
        quantity_after: params[2], reason: params[3], created_at: new Date(),
      });
      return { rows: [] };
    }
    if (sql === 'SELECT quantity FROM items WHERE id = $1 FOR UPDATE') {
      const item = findItem(params[0]);
      return { rows: item ? [{ quantity: item.quantity }] : [] };
    }
    if (sql.startsWith('UPDATE items SET quantity = $1 WHERE id = $2')) {
      const item = findItem(params[1]);
      item.quantity = params[0];
      return { rows: [{ ...item }] };
    }
    if (sql.startsWith('DELETE FROM items')) {
      const item = findItem(params[0]);
      if (!item) return { rows: [] };
      state.items = state.items.filter((i) => i !== item);
      state.movements = state.movements.filter((m) => m.item_id !== item.id); // ON DELETE CASCADE
      return { rows: [{ id: item.id }] };
    }
    if (sql.startsWith('SELECT COUNT(*)::int AS items')) {
      return {
        rows: [{
          items: state.items.length,
          units: state.items.reduce((s, i) => s + i.quantity, 0),
          low: state.items.filter(isLow).length,
        }],
      };
    }
    if (sql.startsWith('SELECT COUNT(*)::int AS movements')) {
      const deltas = state.movements.map((m) => m.delta); // all fake movements are recent
      return {
        rows: [{
          movements: deltas.length,
          units_in: deltas.filter((d) => d > 0).reduce((s, d) => s + d, 0),
          units_out: -deltas.filter((d) => d < 0).reduce((s, d) => s + d, 0),
        }],
      };
    }
    if (sql.includes('FROM stock_movements m JOIN items i') && sql.endsWith('ORDER BY m.id DESC LIMIT 10')) {
      return { rows: [...state.movements].reverse().slice(0, 10).map(withName) };
    }
    if (sql.includes('FROM stock_movements m JOIN items i') && sql.endsWith('ORDER BY m.id')) {
      return { rows: state.movements.map(withName) };
    }
    throw new Error(`fake-db: no fake for query: ${sql}`);
  }

  return {
    state,
    query,
    withTransaction: (fn) => fn({ query }),
    async ping() { if (state.pingFails) throw new Error('database unreachable'); },
  };
}

module.exports = { createFakeDb };
