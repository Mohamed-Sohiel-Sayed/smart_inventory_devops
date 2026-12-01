// Starts the alert service: checks the inventory service for low stock on a timer.
// Alerts are kept in memory (a known limitation: they reset when the service restarts).
const { createApp } = require('./app');
const { createMetrics } = require('./metrics');
const { evaluate } = require('./alerts');

const PORT = process.env.PORT || 4000;
const INVENTORY_URL = process.env.INVENTORY_URL || 'http://inventory:3000';
const POLL_SECONDS = parseInt(process.env.POLL_SECONDS || '10', 10);
const HISTORY_LIMIT = 50;

const state = { active: new Map(), history: [] };
let lastSuccess = 0; // time of the last successful check, in ms

const metrics = createMetrics('alert');
const checks = new metrics.client.Counter({
  name: 'alert_checks_total',
  help: 'Stock checks against the inventory service, by result',
  labelNames: ['result'],
  registers: [metrics.register],
});
const raised = new metrics.client.Counter({
  name: 'alerts_raised_total',
  help: 'Low-stock alerts raised since the service started',
  registers: [metrics.register],
});

async function checkStock() {
  try {
    const res = await fetch(`${INVENTORY_URL}/items/low`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`inventory returned ${res.status}`);
    const lowItems = await res.json();

    const result = evaluate(state.active, lowItems);
    state.active = result.active;
    for (const e of result.events) {
      state.history.unshift(e);
      if (e.event === 'LOW_STOCK') raised.inc();
      console.log(e.event === 'LOW_STOCK'
        ? `LOW_STOCK: ${e.name} is low (${e.quantity} <= ${e.threshold})`
        : `RESOLVED: ${e.name} restocked`);
    }
    state.history.splice(HISTORY_LIMIT);

    lastSuccess = Date.now();
    checks.inc({ result: 'ok' });
  } catch (err) {
    checks.inc({ result: 'error' });
    console.log(`Stock check failed: ${err.message}`);
  }
}

// Ready if a check succeeded within the last 3 intervals
const isReady = () => Date.now() - lastSuccess < POLL_SECONDS * 3 * 1000;

const app = createApp({ state, isReady, metrics });
const server = app.listen(PORT, () => {
  console.log(`Alert service listening on ${PORT}, checking every ${POLL_SECONDS}s`);
  checkStock();
});
const timer = setInterval(checkStock, POLL_SECONDS * 1000);

process.on('SIGTERM', () => {
  console.log('SIGTERM received, shutting down');
  clearInterval(timer);
  server.close(() => process.exit(0));
});
