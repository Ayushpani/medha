// All calls to Sarvam go through here, so several API keys can share the load.
// SARVAM_API_KEY may hold one key or several, comma-separated (for example a teammate's as backup).
// A key that is out of credit (402) or rejected (403) is skipped for 30 minutes, a rate-limited one (429) for a minute,
// and the next key is tried at once. Nobody using the app notices the switch.

const KEYS = String(process.env.SARVAM_API_KEY || '').split(',').map((k) => k.trim()).filter(Boolean);
const cooldown = new Map();

export const sarvamConfigured = KEYS.length > 0;
export const sarvamKeyCount = KEYS.length;

export async function sarvamFetch(url, init = {}) {
  let last = null;
  for (let i = 0; i < KEYS.length; i++) {
    const key = KEYS[i];
    if ((cooldown.get(key) || 0) > Date.now()) continue;
    const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), 'api-subscription-key': key } });
    if (res.status === 402 || res.status === 403 || res.status === 429) {
      cooldown.set(key, Date.now() + (res.status === 429 ? 60_000 : 30 * 60_000));
      console.warn('Sarvam key ' + (i + 1) + ' of ' + KEYS.length + ' unavailable (' + res.status + '), trying the next one');
      last = res;
      continue;
    }
    return res;
  }
  return last || new Response(JSON.stringify({ error: { message: 'No usable Sarvam key', code: 'no_key' } }), { status: 503 });
}

// Hindi written in Roman letters sounds poor in Bulbul (Sarvam's docs say so), so Latin-script Hindi is converted to
// Devanagari before speaking. English words come out as Devanagari too, which the Hindi voice reads naturally.
const translitCache = new Map();
export async function toNativeScript(text, lang = 'hi-IN') {
  const key = lang + '|' + text;
  if (translitCache.has(key)) return translitCache.get(key);
  const res = await sarvamFetch('https://api.sarvam.ai/transliterate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input: text.slice(0, 1000), source_language_code: 'en-IN', target_language_code: lang }),
    signal: AbortSignal.timeout(4000),
  });
  const data = await res.json().catch(() => ({}));
  const out = res.ok && data.transliterated_text ? data.transliterated_text : text;
  translitCache.set(key, out);
  if (translitCache.size > 500) translitCache.delete(translitCache.keys().next().value);
  return out;
}
