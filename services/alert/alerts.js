// The alert rules, as one pure function: no network, no timers, no global state.
// Given the current open alerts and the items that are low right now, it returns the
// new set of open alerts plus the events that happened. Easy to test (test/alerts.test.js).
//
//   item newly at/below its minimum  -> open an alert,   event LOW_STOCK
//   item still low                   -> keep the alert,  update its numbers
//   item no longer low (or deleted)  -> close the alert, event RESOLVED

function evaluate(active, lowItems, now = new Date()) {
  const at = now.toISOString();
  const next = new Map();
  const events = [];

  for (const item of lowItems) {
    const threshold = Number(item.threshold);
    if (!Number.isFinite(threshold) || threshold <= 0) continue;
    const existing = active.get(item.id);
    if (existing) {
      next.set(item.id, { ...existing, name: item.name, quantity: item.quantity, threshold: item.threshold });
    } else {
      const alert = {
        itemId: item.id,
        name: item.name,
        quantity: item.quantity,
        threshold: item.threshold,
        raisedAt: at,
      };
      next.set(item.id, alert);
      events.push({ ...alert, event: 'LOW_STOCK' });
    }
  }

  for (const [itemId, alert] of active) {
    if (!next.has(itemId)) events.push({ ...alert, event: 'RESOLVED', resolvedAt: at });
  }

  return { active: next, events };
}

module.exports = { evaluate };
