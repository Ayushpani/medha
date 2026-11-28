// Stand-ins for Sarvam speech-to-text and Groq Whisper. They check the multipart fields the server sends.
// GET /__say?text=... queues the next transcript; GET /__sarvam?fail=402 makes Sarvam fail (402 = out of credits).
import http from 'node:http';

const say = [];
let sarvamFail = 0;
const log = (...a) => console.log('[stt]', ...a);

function fields(body) {
  const names = [...body.matchAll(/name="([^"]+)"/g)].map((m) => m[1]);
  const value = (n) => { const m = body.match(new RegExp('name="' + n + '"\\r\\n\\r\\n([^\\r]*)')); return m ? m[1] : null; };
  return { names, value };
}

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/__say') { say.push(url.searchParams.get('text')); return json(200, { ok: true }); }
    if (url.pathname === '/__sarvam') { sarvamFail = Number(url.searchParams.get('fail') || 0); return json(200, { ok: true }); }
    const body = Buffer.concat(chunks).toString('latin1');
    const f = fields(body);
    if (url.pathname === '/sarvam') {
      log('sarvam key', req.headers['api-subscription-key'] === 'sarvam-test', 'fields', f.names.join(','), 'model', f.value('model'), 'mode', f.value('mode'), 'lang', f.value('language_code'), 'keyterms', f.value('keyterms'));
      if (sarvamFail) return json(sarvamFail, { error: { message: 'Insufficient credits', code: 'insufficient_quota_error' } });
      return json(200, { request_id: 'r1', transcript: say.shift() || '', language_code: 'hi-IN', language_probability: 0.93 });
    }
    if (url.pathname === '/groq') {
      log('groq key', req.headers.authorization === 'Bearer groq-test', 'fields', f.names.join(','), 'model', f.value('model'));
      return json(200, { text: say.shift() || '' });
    }
    json(404, {});
  });
}).listen(4030, () => log('listening on 4030'));
