// LLM access with a fallback chain.
// Providers are tried in order: Groq (fastest), then each OpenRouter model, then any OpenAI-compatible API.
// A model that fails is put on a cooldown so the next request goes straight to one that works. A rate limit
// cools down only for as long as the provider asks ("try again in 0.9 s"), and a short wait is waited out,
// because the free Groq tier allows about 8,000 tokens a minute per model and one Medha request is about 3,000.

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
    headers: { 'HTTP-Referer': env('PUBLIC_URL', 'http://localhost:3000'), 'X-Title': 'Medha' },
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
  if (err.status === 429) return err.retryAfterMs ? Math.min(60_000, err.retryAfterMs + 250) : 15_000;
  if (err.status === 401 || err.status === 403) return 30 * 60_000; // bad key
  if (err.status === 404 || err.status === 400) return 10 * 60_000; // unknown model or bad request
  if (err.message === 'bad_json') return 5_000;     // one odd reply says little about the next
  return 20_000;                                    // timeout, 5xx
}

// "Please try again in 892.5ms" / "in 1.2s" in the error text, or a Retry-After header, as milliseconds.
export function retryAfterMs(message, header) {
  const m = String(message || '').match(/try again in\s+([\d.]+)\s*(ms|s)\b/i);
  if (m) return Math.ceil(Number(m[1]) * (m[2].toLowerCase() === 's' ? 1000 : 1));
  const h = Number(header);
  return Number.isFinite(h) && h > 0 ? h * 1000 : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pull a JSON object out of a reply, even if the model wrapped it in a code fence or added words.
export function extractJSON(text) {
  if (!text) return null;
  // Reasoning models may put their thinking in <think> tags before the answer.
  const cleaned = String(text).replace(/<think>[\s\S]*?<\/think>/gi, '').replace(/```(?:json)?/gi, '').trim();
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
      if (res.status === 429) err.retryAfterMs = retryAfterMs(err.message, res.headers && res.headers.get && res.headers.get('retry-after'));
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
  const left = () => budgetMs - (Date.now() - started);
  const errors = [];

  async function attempt(provider, model) {
    const id = provider.name + ':' + model;
    try {
      let json;
      try {
        json = await callOnce(provider, model, messages, Math.min(timeoutMs, left()), true);
      } catch (err) {
        // Some models refuse JSON mode. Retry once without it; we parse the JSON ourselves.
        if (err.status !== 400 && err.status !== 404 && err.status !== 422) throw err;
        json = await callOnce(provider, model, messages, Math.min(timeoutMs, left()), false);
      }
      lastGood = id;
      cooldown.delete(id);
      return { json, model: id, ms: Date.now() - started };
    } catch (err) {
      errors.push(id + ' -> ' + err.message);
      console.warn('LLM fallback:', id, 'failed (' + (err.status || '') + ' ' + String(err.message).slice(0, 120) + ')');
      cooldown.set(id, Date.now() + cooldownFor(err));
      // Rate limited for under two seconds: waiting is faster than a weaker model, if the budget allows.
      if (err.status === 429 && err.retryAfterMs && err.retryAfterMs <= 2000 && left() > err.retryAfterMs + 2000) {
        await sleep(err.retryAfterMs + 150);
        try {
          const json = await callOnce(provider, model, messages, Math.min(timeoutMs, left()), true);
          lastGood = id;
          cooldown.delete(id);
          return { json, model: id, ms: Date.now() - started };
        } catch (again) {
          errors.push(id + ' (after waiting) -> ' + again.message);
          cooldown.set(id, Date.now() + cooldownFor(again));
        }
      }
      return null;
    }
  }

  for (const [provider, model] of candidates()) {
    if ((cooldown.get(provider.name + ':' + model) || 0) > Date.now()) continue;
    if (left() < 1500) break;
    const r = await attempt(provider, model);
    if (r) return r;
  }
  // Everything is cooling down: wait for the first model to be free again, if that fits in the budget.
  const soonest = candidates()
    .map(([p, m]) => ({ p, m, at: cooldown.get(p.name + ':' + m) || 0 }))
    .sort((a, b) => a.at - b.at)[0];
  if (soonest && left() - Math.max(0, soonest.at - Date.now()) > 2000) {
    await sleep(Math.max(0, soonest.at - Date.now()));
    const r = await attempt(soonest.p, soonest.m);
    if (r) return r;
  }
  if (!errors.length) errors.push('every model was cooling down');
  const e = new Error('all_models_failed');
  e.code = 'llm_failed';
  e.errors = errors;
  throw e;
}
