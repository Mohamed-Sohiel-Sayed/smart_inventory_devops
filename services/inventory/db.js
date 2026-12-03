// Database access for the inventory service.
// Everything that talks to PostgreSQL lives here, so app.js can be tested
// with a fake database (see test/app.test.js).
const { Pool } = require('pg');

function createDb(config = {}) {
  const pool = new Pool({
    host: config.host || process.env.DB_HOST || 'db',
    user: config.user || process.env.DB_USER || 'inventory',
    password: config.password || process.env.DB_PASSWORD,
    database: config.database || process.env.DB_NAME || 'inventory',
  });

  // An idle connection dropping (e.g. a database restart) must not crash the service
  pool.on('error', (err) => console.error('Idle database client error:', err.message));

  return {
    query: (text, params) => pool.query(text, params),

    // Runs fn(client) inside BEGIN/COMMIT. Any error rolls everything back,
    // so related writes (e.g. new quantity + movement record) succeed or fail together.
    async withTransaction(fn) {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const result = await fn(client);
        await client.query('COMMIT');
        return result;
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
      } finally {
        client.release();
      }
    },

    // Used by the /ready endpoint
    async ping() {
      await pool.query('SELECT 1');
    },

    close: () => pool.end(),
  };
}

// Creates the tables and seeds sample items on first start.
// Safe to run on every start: it only creates what doesn't exist yet.
async function initSchema(db) {
  await db.query(`
    CREATE TABLE IF NOT EXISTS items (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      quantity INTEGER NOT NULL DEFAULT 0,
      threshold INTEGER NOT NULL DEFAULT 5
    )`);

  // Every stock change is recorded here; this history powers the reports.
  // Deleting an item deletes its history too (ON DELETE CASCADE).
  await db.query(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      delta INTEGER NOT NULL,
      quantity_after INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`);
  await db.query(
    'CREATE INDEX IF NOT EXISTS stock_movements_created_at ON stock_movements (created_at)'
  );

  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM items');
  if (rows[0].n === 0) {
    await db.query(`
      INSERT INTO items (name, quantity, threshold) VALUES
        ('Laptop', 12, 5), ('Mouse', 40, 10), ('Keyboard', 6, 5), ('Monitor', 3, 4)`);
  }
}

module.exports = { createDb, initSchema };
