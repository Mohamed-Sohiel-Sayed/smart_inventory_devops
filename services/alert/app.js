// Alert service HTTP API. Like the inventory service, createApp() only builds the app;
// server.js runs the stock checks and starts listening.
const express = require('express');
const { createMetrics } = require('./metrics');

// state: { active: Map of open alerts, history: newest-first list of events }
function createApp({ state, isReady = () => true, metrics = createMetrics('alert') }) {
  const app = express();
  app.use(metrics.middleware);

  new metrics.client.Gauge({
    name: 'alerts_active',
    help: 'Number of open low-stock alerts',
    registers: [metrics.register],
    collect() { this.set(state.active.size); },
  });

  // Liveness: the process is running
  app.get('/health', (req, res) => res.json({ status: 'ok', service: 'alert' }));

  // Readiness: the last stock check reached the inventory service recently
  app.get('/ready', (req, res) => {
    if (isReady()) return res.json({ status: 'ready' });
    res.status(503).json({ status: 'cannot reach inventory service' });
  });

  app.get('/metrics', metrics.handler);

  app.get('/alerts', (req, res) => {
    res.json({ active: [...state.active.values()], history: state.history });
  });

  return app;
}

module.exports = { createApp };
