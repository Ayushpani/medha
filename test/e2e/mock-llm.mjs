// A fake OpenAI-compatible API. "busy-model" always rate-limits, "good-model" answers.
import http from 'node:http';

const plans = [
  [/chashma/i, { think: 'saving location', lang: 'hinglish', reply: 'Yaad rakh liya, aapka chashma TV ke paas hai.', actions: [{ type: 'save_memory', text: 'Chashma TV ke paas hai', subject: 'Chashma', kind: 'place' }] }],
  [/electrician/i, (ctx) => {
    const d = new Date(ctx.now.slice(0, 10)); d.setDate(d.getDate() + 6);
    const at = d.toISOString().slice(0, 10) + 'T11:00';
    return { think: 'event', lang: 'hinglish', reply: 'Theek hai, us din subah yaad dila dungi ki electrician aayega.', actions: [{ type: 'add_event', title: 'Electrician aayega', at, remind_at: null }] };
  }],
  [/sharma/i, { think: 'pay', lang: 'hinglish', reply: 'Sharma ji ko 500 rupaye bhejun? Haan boliye.', actions: [{ type: 'upi', person: 'Sharma ji', amount: 500 }] }],
  [/goli/i, { think: 'meds', lang: 'hinglish', reply: 'Do dawaiyan suni.', actions: [{ type: 'add_medicines', medicines: [{ name: 'BP wali goli', dose: { amount: 1, unit: 'goli' }, slots: ['morning'], clock: [], food: 'after', duration: { days: 30, ongoing: false } }, { name: null, dose: null, slots: ['night'], clock: [], food: null, duration: null }] }] }],
];

http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const data = JSON.parse(body || '{}');
    if (data.model === 'busy-model') { res.writeHead(429, { 'content-type': 'application/json' }); return res.end('{"error":{"message":"rate limited"}}'); }
    const user = data.messages.filter((m) => m.role === 'user').pop().content;
    const ctx = JSON.parse(data.messages[1].content.replace(/^CONTEXT /, ''));
    let plan = { think: 'chat', lang: 'hinglish', reply: 'Ji, main sun rahi hoon.', actions: [] };
    for (const [re, p] of plans) if (re.test(user)) { plan = typeof p === 'function' ? p(ctx) : p; break; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(plan) + '\n```' } }] }));
  });
}).listen(4010, () => console.log('mock llm on 4010'));
