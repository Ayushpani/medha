// The fallback chain under the free-tier rate limits, with a stand-in provider (no network, no keys).
import { test } from 'node:test';
import assert from 'node:assert/strict';

process.env.NO_DOTENV = '1';
process.env.GROQ_API_KEY = 'test';
process.env.GROQ_MODELS = 'model-a,model-b';
for (const k of ['OPENROUTER_API_KEY', 'LLM_API_KEY', 'SARVAM_API_KEY', 'SARVAM_API_KEYS']) process.env[k] = '';

const calls = [];
let script = [];   // what the stand-in answers, in order
globalThis.fetch = async (url, opts) => {
  const body = JSON.parse(opts.body);
  calls.push(body.model);
  const next = script.shift() || { ok: true };
  if (next.status) {
    return new Response(JSON.stringify({ error: { message: next.message || 'error' } }), { status: next.status, headers: { 'Content-Type': 'application/json' } });
  }
  return new Response(JSON.stringify({ choices: [{ message: { content: next.content || '{"reply":"ok","actions":[]}' } }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
};
const { chatJSON, retryAfterMs, extractJSON } = await import('../server/llm.js');
const msgs = [{ role: 'user', content: 'hi' }];

test('reads the wait a provider asks for', () => {
  assert.equal(retryAfterMs('Please try again in 892.5ms. Need more tokens?'), 893);
  assert.equal(retryAfterMs('Please try again in 1.2s'), 1200);
  assert.equal(retryAfterMs('slow down', '3'), 3000);
  assert.equal(retryAfterMs('slow down'), null);
});

test('JSON is found inside thinking tags and code fences', () => {
  assert.deepEqual(extractJSON('<think>the user wants x</think>\n```json\n{"reply":"ok"}\n```'), { reply: 'ok' });
  assert.equal(extractJSON('no json here'), null);
});

test('a short rate limit is waited out on the same model instead of failing', async () => {
  calls.length = 0;
  script = [{ status: 429, message: 'Rate limit reached. Please try again in 300ms.' }, { ok: true }];
  const r = await chatJSON(msgs);
  assert.equal(r.model, 'groq:model-a');
  assert.deepEqual(calls, ['model-a', 'model-a']);
});

test('a long rate limit moves on to the next model', async () => {
  calls.length = 0;
  script = [{ status: 429, message: 'Please try again in 40s.' }, { ok: true }];
  const r = await chatJSON(msgs);
  assert.equal(r.model, 'groq:model-b', JSON.stringify(calls));
});

test('with every model cooling down briefly, it waits for the first free one', async () => {
  calls.length = 0;
  // model-a is cooling for ~40 s from the last test; model-b is now made to cool for under 2 s.
  script = [{ status: 429, message: 'Please try again in 2.5s.' }, { ok: true }];
  const r = await chatJSON(msgs, { budgetMs: 8000 });
  assert.equal(r.model, 'groq:model-b', JSON.stringify(calls));
  assert.deepEqual(calls, ['model-b', 'model-b']);
});

test('when nothing can answer in time, the error says why', async () => {
  script = [{ status: 500 }, { status: 500 }, { status: 500 }];
  await assert.rejects(chatJSON(msgs, { budgetMs: 3000 }), (e) => e.code === 'llm_failed' && e.errors.length > 0);
});
