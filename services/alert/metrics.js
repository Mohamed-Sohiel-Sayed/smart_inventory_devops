// Prometheus metrics, served at GET /metrics.
// Prometheus scrapes this endpoint; Grafana draws graphs from it.
const client = require('prom-client');

function createMetrics(serviceName) {
  const register = new client.Registry();
  register.setDefaultLabels({ service: serviceName });

  // Process-level numbers: CPU, memory, event loop lag, ...
  client.collectDefaultMetrics({ register });

  const httpRequests = new client.Counter({
    name: 'http_requests_total',
    help: 'Number of HTTP requests',
    labelNames: ['method', 'route', 'status'],
    registers: [register],
  });

  const httpDuration = new client.Histogram({
    name: 'http_request_duration_seconds',
    help: 'How long HTTP requests take',
    labelNames: ['method', 'route', 'status'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [register],
  });

  // Express middleware: counts and times every request.
  // "route" uses the route pattern (/items/:id/adjust), not the real URL (/items/7/adjust),
  // so the number of different label values stays small.
  function middleware(req, res, next) {
    if (req.path === '/metrics') return next(); // don't count Prometheus's own scrapes
    const stop = httpDuration.startTimer();
    res.on('finish', () => {
      const route = req.route ? req.baseUrl + req.route.path : 'unmatched';
      const labels = { method: req.method, route, status: String(res.statusCode) };
      httpRequests.inc(labels);
      stop(labels);
    });
    next();
  }

  async function handler(req, res) {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  }

  return { client, register, middleware, handler };
}

module.exports = { createMetrics };
