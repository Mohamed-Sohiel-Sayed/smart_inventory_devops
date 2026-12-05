// Unit tests for the alert rules (alerts.js). Pure function: no server, no network.
const { test } = require('node:test');
const assert = require('node:assert');
const { evaluate } = require('../alerts');

const NOW = new Date('2026-12-01T10:00:00Z');
const LATER = new Date('2026-12-01T10:05:00Z');
const keyboard = { id: 3, name: 'Keyboard', quantity: 5, threshold: 5 };
const monitor = { id: 4, name: 'Monitor', quantity: 3, threshold: 4 };

test('an item that becomes low opens an alert and a LOW_STOCK event', () => {
  const { active, events } = evaluate(new Map(), [keyboard], NOW);
  assert.strictEqual(active.size, 1);
  assert.deepStrictEqual(active.get(3), {
    itemId: 3, name: 'Keyboard', quantity: 5, threshold: 5, raisedAt: NOW.toISOString(),
  });
  assert.deepStrictEqual(events.map((e) => [e.itemId, e.event]), [[3, 'LOW_STOCK']]);
});

test('an item that stays low keeps its alert, without a new event', () => {
  const first = evaluate(new Map(), [keyboard], NOW);
  const second = evaluate(first.active, [{ ...keyboard, quantity: 2 }], LATER);
  assert.strictEqual(second.events.length, 0);
  assert.strictEqual(second.active.get(3).quantity, 2);               // numbers updated
  assert.strictEqual(second.active.get(3).raisedAt, NOW.toISOString()); // original time kept
});

test('a restocked item closes its alert with a RESOLVED event', () => {
  const first = evaluate(new Map(), [keyboard, monitor], NOW);
  const second = evaluate(first.active, [monitor], LATER);
  assert.deepStrictEqual([...second.active.keys()], [4]);
  assert.deepStrictEqual(second.events.map((e) => [e.itemId, e.event]), [[3, 'RESOLVED']]);
  assert.strictEqual(second.events[0].resolvedAt, LATER.toISOString());
});

test('nothing low and nothing open: no alerts, no events', () => {
  const { active, events } = evaluate(new Map(), [], NOW);
  assert.strictEqual(active.size, 0);
  assert.strictEqual(events.length, 0);
});

test('evaluate does not modify the map it was given', () => {
  const before = evaluate(new Map(), [keyboard], NOW).active;
  evaluate(before, [], LATER);
  assert.strictEqual(before.size, 1);
});
test('an item with zero threshold does not open an alert', () => {
  const zeroThresholdItem = {
    id: 5,
    name: 'Keyboard',
    quantity: 0,
    threshold: 0,
  };

  const { active, events } = evaluate(
    new Map(),
    [zeroThresholdItem],
    NOW
  );

  assert.strictEqual(active.size, 0);
  assert.strictEqual(events.length, 0);
});
