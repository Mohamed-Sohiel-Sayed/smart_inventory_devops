// Shared helpers for the API tests. They run against an app that is already deployed
// (Kubernetes, or Docker Compose locally), always through Nginx, like a browser would.
//   BASE_URL=http://192.168.1.82 node --test api/*.test.js
const BASE_URL = (process.env.BASE_URL || 'http://localhost').replace(/\/$/, '');

// One HTTP call. Returns the status, the parsed JSON body (if any) and the raw text.
async function api(method, path, body) {
  const res = await fetch(BASE_URL + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, headers: res.headers };
}

// A name no other test run uses, e.g. "API stock k3f9x2ab"
function uniqueName(label) {
  return `API ${label} ${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// Creates an item for one test and deletes it again when the test ends,
// whether the test passed or not, so the real database is left as it was.
async function createTestItem(t, { label = 'item', quantity = 50, threshold = 5 } = {}) {
  const res = await api('POST', '/api/items', { name: uniqueName(label), quantity, threshold });
  if (res.status !== 201) throw new Error(`could not create a test item: ${res.status} ${res.text}`);
  t.after(() => api('DELETE', `/api/items/${res.body.id}`));
  return res.body;
}

module.exports = { BASE_URL, api, uniqueName, createTestItem };
