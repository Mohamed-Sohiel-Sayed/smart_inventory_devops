// Starts the inventory service: connects the app to PostgreSQL and listens for requests.
const { createApp } = require('./app');
const { createDb, initSchema } = require('./db');

const PORT = process.env.PORT || 3000;
const db = createDb();

let initialized = false;
const app = createApp({ db, isInitialized: () => initialized });

// Start listening right away, so /health answers while the database is still starting.
// /ready stays "not ready" until the tables exist, so Kubernetes won't send traffic yet.
const server = app.listen(PORT, () => console.log(`Inventory service listening on ${PORT}`));

// Retries because the database may still be starting (common in Docker Compose and Kubernetes)
async function initWithRetry(retries = 20) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await initSchema(db);
      initialized = true;
      console.log('Database ready');
      return;
    } catch (err) {
      console.log(`Database not ready (attempt ${attempt}/${retries}): ${err.message}`);
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
  }
  console.error('Could not connect to the database, exiting');
  process.exit(1);
}
initWithRetry();

// Kubernetes sends SIGTERM before stopping a pod: finish open requests, then exit cleanly
process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down');
  server.close(() => db.close().finally(() => process.exit(0)));
});
