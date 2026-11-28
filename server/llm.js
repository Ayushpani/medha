// LLM access with a fallback chain.
// Providers are tried in order: Groq (fastest), then each OpenRouter model, then any OpenAI-compatible API.
// A model that fails is put on a cooldown so the next request goes straight to one that works.

import { sarvamConfigured, sarvamFetch } from './sarvam.js';

const env = (k, d = '') => (process.env[k] || d).trim();

function list(value) {
  return value.split(',').map((s) => s.trim()).filter(Boolean);
}

const providers = [];

if (env('GROQ_API_KEY')) {
  providers.push({
    name: 'groq',
    base: 'https://api.groq.com/openai/v1',
    key: env('GROQ_API_KEY'),
    // Measured on Groq: Qwen 3.8 27B ~0.3 s and keeps Hinglish in Roman script; gpt-oss-120b ~0.9 s.
    models: list(env('GROQ_MODELS', 'qwen/qwen3.8-27b,openai/gpt-oss-120b,openai/gpt-oss-20b')),
    headers: {},
  });
}

if (env('OPENROUTER_API_KEY')) {
  providers.push({
    name: 'openrouter',
    base: 'https://openrouter.ai/api/v1',
    key: env('OPENROUTER_API_KEY'),
    models: list(env('OPENROUTER_MODELS',
      'google/gemini-2.5-flash,meta-llama/llama-3.3-70b-instruct:free,deepseek/deepseek-chat-v3-0324:free,mistralai/mistral-small-3.2-24b-instruct:free')),
    headers: { 'HTTP-Referer': env('PUBLIC_URL', 'http://localhost:3000'), 'X-Title': 'Yaad Saarthi' },
  });
}

// Sarvam's own model, strong in Indian languages, as the backup when the free Groq limits are used up.
// About ₹0.03 per call (₹10 per million input tokens, ₹25 per million output). Set SARVAM_LLM=0 to switch it off.
if (sarvamConfigured && env('SARVAM_LLM', '1') !== '0') {
  providers.push({
    name: 'sarvam',
    base: 'https://api.sarvam.ai/v2',
    key: '',
    models: list(env('SARVAM_LLM_MODELS', 'sarvam-105b')),
    headers: {},
    fetch: sarvamFetch,   // rotates between Sarvam keys
  });
}

if (env('LLM_API_KEY')) {
  providers.push({
    name: 'custom',
    base: env('LLM_BASE_URL', 'https://api.openai.com/v1').replace(/\/$/, ''),
    key: env('LLM_API_KEY'),
    models: list(env('LLM_MODEL', 'gpt-4o-mini')),
    headers: {},
  });
}

export const llmConfigured = providers.length > 0;
export const llmProviders = providers.map((p) => ({ name: p.name, models: p.models.length }));

const cooldown = new Map();
let lastGood = null;

function cooldownFor(err) {
  if (err.status === 429) return 60_000;            // rate limited: try again in a minute
  if (err.status === 401 || err.status === 403) return 30 * 60_000; // bad key
  if (err.status === 404 || err.status === 400) return 10 * 60_000; // unknown model or bad request
  return 20_000;                                    // timeout, 5xx, bad JSON
}

// Pull a JSON object out of a reply, even if the model wrapped it in a code fence or added words.
export function extractJSON(text) {
  if (!text) return null;
  const cleaned = String(text).replace(/```(?:json)?/gi, '').trim();
  try { return JSON.parse(cleaned); } catch { /* try the outermost braces */ }
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try { return JSON.parse(cleaned.slice(start, end + 1)); } catch { return null; }
}

async function callOnce(provider, model, messages, timeoutMs, useJsonMode) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const body = { model, messages, temperature: 0.2, max_tokens: 900 };
    if (useJsonMode) body.response_format = { type: 'json_object' };
    // Reasoning models think before answering; our own prompt already asks for a short "think" field,
    // so keep their hidden reasoning minimal (it costs time and the daily token limit).
    if (provider.name === 'groq' && /gpt-oss/.test(model)) body.reasoning_effort = 'low';
    if (provider.name === 'groq' && /qwen3/.test(model)) body.reasoning_effort = 'none';
    const res = await (provider.fetch || fetch)(provider.base + '/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(provider.key ? { Authorization: 'Bearer ' + provider.key } : {}), ...provider.headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error((data.error && (data.error.message || data.error.code)) || 'http_' + res.status);
      err.status = res.status;
      throw err;
    }
    const content = data.choices?.[0]?.message?.content;
    const json = extractJSON(content);
    if (!json) { const err = new Error('bad_json'); err.status = 0; throw err; }
    return json;
  } catch (err) {
    if (err.name === 'AbortError') { const e = new Error('timeout'); e.status = 0; throw e; }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// Ordered list of [provider, model], starting with the one that worked last time.
function candidates() {
  const all = [];
  for (const p of providers) for (const m of p.models) all.push([p, m]);
  if (lastGood) {
    const i = all.findIndex(([p, m]) => p.name + ':' + m === lastGood);
    if (i > 0) all.unshift(all.splice(i, 1)[0]);
  }
  return all;
}

export async function chatJSON(messages, { timeoutMs = 4500, budgetMs = 8000 } = {}) {
  if (!llmConfigured) { const e = new Error('key_not_set'); e.code = 'key_not_set'; throw e; }
  const started = Date.now();
  const errors = [];
  for (const [provider, model] of candidates()) {
    const id = provider.name + ':' + model;
    if ((cooldown.get(id) || 0) > Date.now()) continue;
    const left = budgetMs - (Date.now() - started);
    if (left < 1500) break;
    try {
      let json;
      try {
        json = await callOnce(provider, model, messages, Math.min(timeoutMs, left), true);
      } catch (err) {
        // Some models refuse JSON mode. Retry once without it; we parse the JSON ourselves.
        if (err.status !== 400 && err.status !== 404 && err.status !== 422) throw err;
        json = await callOnce(provider, model, messages, Math.min(timeoutMs, budgetMs - (Date.now() - started)), false);
      }
      lastGood = id;
      return { json, model: id, ms: Date.now() - started };
    } catch (err) {
      errors.push(id + ' -> ' + err.message);
      console.warn('LLM fallback:', id, 'failed (' + (err.status || '') + ' ' + String(err.message).slice(0, 120) + '), trying the next model');
      cooldown.set(id, Date.now() + cooldownFor(err));
    }
  }
  const e = new Error('all_models_failed');
  e.code = 'llm_failed';
  e.errors = errors;
  throw e;
}
