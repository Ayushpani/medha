// The AI's answer is untrusted input: sanitizePlan is the only way its actions reach the phone.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizePlan } from '../server/agent.js';

const ctx = { memories: [{ id: 'y1', subject: 'Chashma', text: 'Chashma TV ke paas hai' }] };

test('unknown action types and non-objects are dropped', () => {
  const p = sanitizePlan({ reply: 'ok', actions: [{ type: 'rm_rf' }, null, 'torch', { type: 'torch', on: true }] }, ctx);
  assert.deepEqual(p.actions, [{ type: 'torch', on: true }]);
});

test('at most six actions are kept', () => {
  const p = sanitizePlan({ reply: 'ok', actions: Array.from({ length: 20 }, () => ({ type: 'battery' })) }, ctx);
  assert.equal(p.actions.length, 6);
});

test('a memory can only be changed or deleted by an id the phone sent', () => {
  const p = sanitizePlan({ reply: 'ok', actions: [
    { type: 'update_memory', id: 'y1', text: 'Chashma drawer mein hai', subject: 'Chashma' },
    { type: 'delete_memory', id: 'invented-id' },
  ] }, ctx);
  assert.equal(p.actions.length, 1);
  assert.equal(p.actions[0].type, 'update_memory');
});

test('a payment carries only a well-formed UPI ID or a 10-digit mobile number', () => {
  const good = sanitizePlan({ reply: 'ok', actions: [{ type: 'upi', person: 'Ankita', amount: 5, upi: 'Ankita@OKAXIS', phone: '+91 97573 39340' }] }, ctx).actions[0];
  assert.equal(good.upi, 'ankita@okaxis');
  assert.equal(good.phone, '9757339340');
  const bad = sanitizePlan({ reply: 'ok', actions: [{ type: 'upi', person: 'Ankita', amount: -5, upi: 'javascript:alert(1)', phone: '12345' }] }, ctx).actions[0];
  assert.equal(bad.upi, null);
  assert.equal(bad.phone, null);
  assert.equal(bad.amount, null);
  assert.equal(sanitizePlan({ reply: 'ok', actions: [{ type: 'upi', amount: 5 }] }, ctx).actions.length, 0, 'no payee, no payment');
});

test('replies are bounded in length', () => {
  const p = sanitizePlan({ reply: 'x'.repeat(5000), speak: 'y'.repeat(5000), actions: [] }, ctx);
  assert.ok(p.reply.length <= 400);
  assert.ok(p.speak.length <= 500);
});

test('garbage instead of a plan gives an empty, safe plan', () => {
  for (const junk of [null, 'text', 42, [], { actions: 'all' }]) {
    const p = sanitizePlan(junk, ctx);
    assert.equal(p.reply, '');
    assert.deepEqual(p.actions, []);
  }
});
