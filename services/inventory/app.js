// Inventory service HTTP API.
// createApp() only builds the Express app; it doesn't connect to anything or start
// listening. That's what lets the tests run it with a fake database (test/app.test.js).
// server.js wires it to the real database and starts it.
const express = require('express');
const { createMetrics } = require('./metrics');

// Express 4 doesn't catch errors thrown in async handlers; without this wrapper a single
// failed query becomes an unhandled rejection and kills the process.
const safe = (handler) => (req, res) =>
  handler(req, res).catch((err) => {
    console.error(`${req.method} ${req.originalUrl} failed:`, err.message);
    res.status(500).json({ error: 'internal error' });
  });

// PostgreSQL stores ids and quantities as INTEGER, which can't hold more than this.
// Larger values must be refused here with 400; otherwise the database rejects them
// and the request fails with 500 (found by the API tests, tests/api/limits.test.js).
const MAX_INTEGER = 2147483647;

// "7" -> 7; anything that isn't a positive whole number the database can store -> null
function parseId(value) {
  if (!/^\d+$/.test(String(value))) return null;
  const id = Number(value);
  return id <= MAX_INTEGER ? id : null;
}

// Accepts 5, -3, "5", "-3"; rejects 1.5, "abc", "", true, and numbers beyond MAX_INTEGER
function parseInteger(value) {
  let number = null;
  if (typeof value === 'number' && Number.isInteger(value)) number = value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) number = Number(value);
  if (number === null || Math.abs(number) > MAX_INTEGER) return null;
  return number;
}

// Item names: at least one letter; only letters, digits, spaces and - . / " '
// (so "USB-C cable" and 'Dell 24" Monitor' are fine, "12345" and "Mouse@123" are not).
// \p{L} means any letter in any language, \p{N} any digit.
const NAME_MAX_LENGTH = 100;
function checkName(name) {
  if (name.length > NAME_MAX_LENGTH) return `name must be at most ${NAME_MAX_LENGTH} characters`;
  if (!/\p{L}/u.test(name)) return 'name must contain at least one letter';
  if (!/^[\p{L}\p{N} .\-\/"']+$/u.test(name)) {
    return 'name may only contain letters, numbers, spaces and - . / " \'';
  }
  return null;
}

// Makes a value safe for one CSV cell: quotes it if needed, and stops spreadsheet
// programs from treating text like "=SUM(...)" as a formula.
function csvCell(value) {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@]/.test(text) && !/^-?\d+$/.test(text)) text = `'${text}`;
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function createApp({ db, isInitialized = () => true, metrics = createMetrics('inventory') }) {
  const app = express();
  app.use(express.json());
  app.use(metrics.middleware);

  // Business numbers for Grafana, read from the database each time Prometheus scrapes
  new metrics.client.Gauge({
    name: 'inventory_items_total',
    help: 'Number of items in the inventory',
    registers: [metrics.register],
    async collect() {
      try {
        const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM items');
        this.set(rows[0].n);
      } catch { /* database unavailable: skip this value */ }
    },
  });
  new metrics.client.Gauge({
    name: 'inventory_low_stock_items',
    help: 'Number of items at or below their minimum',
    registers: [metrics.register],
    async collect() {
      try {
        const { rows } = await db.query(
          ' SELECT COUNT(*)::int AS n FROM items WHERE threshold > 0 AND quantity <= threshold'
        );
        this.set(rows[0].n);
      } catch { /* database unavailable: skip this value */ }
    },
  });

  // ---- Health -------------------------------------------------------------

  // Liveness: "the process is running". Kubernetes restarts the container if this fails.
  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'inventory' }));

  // Readiness: "I can do real work". Kubernetes only sends traffic when this passes.
  app.get('/ready', async (req, res) => {
    if (!isInitialized()) return res.status(503).json({ status: 'starting' });
    try {
      await db.ping();
      res.json({ status: 'ready' });
    } catch {
      res.status(503).json({ status: 'database unreachable' });
    }
  });

  app.get('/metrics', metrics.handler);

  // ---- Items --------------------------------------------------------------

  app.get('/items', safe(async (req, res) => {
    const { rows } = await db.query('SELECT * FROM items ORDER BY id');
    res.json(rows);
  }));

  app.get('/items/low', safe(async (req, res) => {
    const { rows } = await db.query(
      'SELECT * FROM items WHERE threshold > 0 AND quantity <= threshold ORDER BY id'
    );
    res.json(rows);
  }));

  app.post('/items', safe(async (req, res) => {
    const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
    if (!name) return res.status(400).json({ error: 'name is required' });
    const nameError = checkName(name);
    if (nameError) return res.status(400).json({ error: nameError });

    const quantity = req.body.quantity === undefined ? 0 : parseInteger(req.body.quantity);
    const threshold = req.body.threshold === undefined ? 5 : parseInteger(req.body.threshold);
    if (quantity === null || quantity < 0 || threshold === null || threshold < 0) {
      return res.status(400).json({ error: 'quantity and threshold must be whole numbers, 0 or more' });
    }

    // The item and its starting-stock movement are saved together, or not at all
    const item = await db.withTransaction(async (tx) => {
      // "Mouse" and "mouse" are the same product: refuse a name that only differs in case
      const existing = await tx.query(
        'SELECT id FROM items WHERE LOWER(name) = LOWER($1)',
        [name]
      );
      if (existing.rows.length > 0) return null;

      const { rows } = await tx.query(
        'INSERT INTO items (name, quantity, threshold) VALUES ($1, $2, $3) RETURNING *',
        [name, quantity, threshold]
      );
      if (quantity > 0) {
        await tx.query(
          'INSERT INTO stock_movements (item_id, delta, quantity_after, reason) VALUES ($1, $2, $3, $4)',
          [rows[0].id, quantity, quantity, 'created']
        );
      }
      return rows[0];
    });
    if (!item) return res.status(409).json({ error: `an item named "${name}" already exists` });
    res.status(201).json(item);
  }));

  // Change stock by a delta, e.g. {"delta": -1} after a sale or {"delta": 10} after restocking.
  // Optional {"reason": "..."} is stored with the movement.
  app.post('/items/:id/adjust', safe(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'invalid item id' });

    const delta = parseInteger(req.body.delta);
    if (delta === null || delta === 0) {
      return res.status(400).json({ error: 'delta must be a whole number other than 0' });
    }
    const reason =
      typeof req.body.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim().slice(0, 100)
        : 'adjustment';

    const item = await db.withTransaction(async (tx) => {
      // FOR UPDATE locks the row, so two simultaneous adjustments can't overwrite each other
      const { rows } = await tx.query(
        'SELECT quantity FROM items WHERE id = $1 FOR UPDATE',
        [id]
      );
      if (rows.length === 0) return null;

      const before = rows[0].quantity;
      const after = Math.max(before + delta, 0); // stock never goes below 0
      if (after > MAX_INTEGER) return { tooLarge: true };
      const updated = await tx.query(
        'UPDATE items SET quantity = $1 WHERE id = $2 RETURNING *',
        [after, id]
      );
      // Record the change that actually happened (may be smaller than requested at 0)
      if (after !== before) {
        await tx.query(
          'INSERT INTO stock_movements (item_id, delta, quantity_after, reason) VALUES ($1, $2, $3, $4)',
          [id, after - before, after, reason]
        );
      }
      return updated.rows[0];
    });

    if (!item) return res.status(404).json({ error: 'item not found' });
    if (item.tooLarge) return res.status(400).json({ error: 'the new quantity would be too large' });
    res.json(item);
  }));

  app.delete('/items/:id', safe(async (req, res) => {
    const id = parseId(req.params.id);
    if (id === null) return res.status(400).json({ error: 'invalid item id' });
    const { rows } = await db.query('DELETE FROM items WHERE id = $1 RETURNING id', [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'item not found' });
    res.status(204).end();
  }));

  // ---- Reports ------------------------------------------------------------

  app.get('/reports/summary', safe(async (req, res) => {
    const totals = await db.query(`
      SELECT COUNT(*)::int AS items,
             COALESCE(SUM(quantity), 0)::int AS units,
             (COUNT(*) FILTER (WHERE threshold > 0 AND quantity <= threshold))::int AS low
      FROM items`);
    const lowStock = await db.query(
      'SELECT * FROM items WHERE threshold > 0 AND quantity <= threshold ORDER BY quantity - threshold, id'
    );
    const last24h = await db.query(`
      SELECT COUNT(*)::int AS movements,
             COALESCE(SUM(delta) FILTER (WHERE delta > 0), 0)::int AS units_in,
             COALESCE(-SUM(delta) FILTER (WHERE delta < 0), 0)::int AS units_out
      FROM stock_movements
      WHERE created_at > now() - interval '24 hours'`);
    const recent = await db.query(`
      SELECT m.id, m.item_id, i.name AS item_name, m.delta, m.quantity_after, m.reason, m.created_at
      FROM stock_movements m JOIN items i ON i.id = m.item_id
      ORDER BY m.id DESC LIMIT 10`);

    const t = totals.rows[0];
    const d = last24h.rows[0];
    res.json({
      generatedAt: new Date().toISOString(),
      totalItems: t.items,
      totalUnits: t.units,
      lowStockCount: t.low,
      lowStock: lowStock.rows,
      last24Hours: { movements: d.movements, unitsIn: d.units_in, unitsOut: d.units_out },
      recentMovements: recent.rows,
    });
  }));

  app.get('/reports/movements.csv', safe(async (req, res) => {
    const { rows } = await db.query(`
      SELECT m.id, m.item_id, i.name AS item_name, m.delta, m.quantity_after, m.reason, m.created_at
      FROM stock_movements m JOIN items i ON i.id = m.item_id
      ORDER BY m.id`);
    const header = ['id', 'item_id', 'item_name', 'delta', 'quantity_after', 'reason', 'created_at'];
    const lines = rows.map((r) =>
      [r.id, r.item_id, r.item_name, r.delta, r.quantity_after, r.reason,
        r.created_at instanceof Date ? r.created_at.toISOString() : r.created_at]
        .map(csvCell).join(',')
    );
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="stock-movements.csv"');
    res.send([header.join(','), ...lines].join('\n') + '\n');
  }));

  return app;
}

module.exports = { createApp, parseId, parseInteger, checkName, csvCell, MAX_INTEGER };
