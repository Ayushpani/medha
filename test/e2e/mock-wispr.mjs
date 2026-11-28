// A stand-in for Wispr Flow that follows the documented protocol and checks what the phone sends.
import http from 'node:http';
import { WebSocketServer } from 'ws';

const say = [];            // what the next transcription returns
let breakStreaming = false;
const log = (...a) => console.log('[wispr]', ...a);

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', () => {
    const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (url.pathname === '/__say') { say.push(url.searchParams.get('text')); return json(200, { ok: true }); }
    if (url.pathname === '/__break') { breakStreaming = url.searchParams.get('on') === '1'; return json(200, { ok: true }); }
    const auth = req.headers.authorization || '';
    if (url.pathname === '/api/v1/dash/generate_access_token') {
      const b = JSON.parse(body || '{}');
      log('token for client', b.client_id, 'secs', b.duration_secs, 'auth ok', auth === 'Bearer test-key');
      return json(200, { access_token: 'jwt-test', expires_in: 3600 });
    }
    if (url.pathname === '/api/v1/dash/warmup_dash') { log('warmup'); return json(200, { status: 'warmed' }); }
    if (url.pathname === '/api/v1/dash/api') {
      const b = JSON.parse(body || '{}');
      log('REST upload', Math.round(b.audio.length / 1024) + 'KB', 'lang', b.language, 'dict', (b.context.dictionary_context || []).length, 'question', b.context.conversation ? 'yes' : 'no', 'properties', Boolean(b.properties));
      return json(200, { id: 'x', text: say.shift() || '', detected_language: 'hi', total_time: 400 });
    }
    json(404, { detail: 'not found' });
  });
});

const wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://x');
  if (url.pathname !== '/api/v1/dash/client_ws' || url.searchParams.get('client_key') !== 'Bearer jwt-test') {
    log('bad ws connect', url.pathname, url.searchParams.get('client_key'));
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    let packets = 0;
    let expected = 0;
    const problems = [];
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      if (m.type === 'auth') {
        if (breakStreaming) { log('stream refused (test)'); ws.send(JSON.stringify({ status: 'error' })); return ws.close(); }
        log('stream auth: token', m.access_token === 'jwt-test', 'lang', m.language, 'app', m.context && m.context.app && m.context.app.name, 'question', Boolean(m.context && m.context.conversation));
        return ws.send(JSON.stringify({ status: 'auth' }));
      }
      if (m.type === 'append') {
        const p = m.audio_packets;
        if (m.position !== expected) problems.push('position ' + m.position + ' expected ' + expected);
        const bytes = Buffer.from(p.packets[0], 'base64').length;
        if (bytes !== 32000) problems.push('packet bytes ' + bytes);
        if (p.packet_duration !== 1 || p.audio_encoding !== 'wav' || p.byte_encoding !== 'base64' || p.volumes.length !== p.packets.length) problems.push('packet fields');
        packets += p.packets.length;
        expected = m.position + p.packets.length;
        return;
      }
      if (m.type === 'commit') {
        if (m.total_packets !== packets) problems.push('commit total ' + m.total_packets + ' vs ' + packets);
        log('stream commit:', packets, 'packets of 1 s;', problems.length ? 'PROBLEMS ' + problems.join(', ') : 'all packets valid');
        ws.send(JSON.stringify({ status: 'info', message: { event: 'commit_received' } }));
        setTimeout(() => {
          ws.send(JSON.stringify({ status: 'text', position: 0, final: true, body: { text: say.shift() || '', detected_language: 'hi' } }));
          ws.close();
        }, 300);
      }
    });
  });
});

server.listen(4020, () => log('listening on 4020'));
