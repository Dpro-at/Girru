// A small OpenAI-format API on 127.0.0.1 for the contract tests. Set `mock.mode` to choose what it does.
import http from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

export const GOOD_KEY = 'mock-key-for-tests-only';
const chunk = (delta, finish = null) => ({ id: 'mock', object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }] });

export async function startMock({ authHeader = 'authorization' } = {}) {
  const mock = { mode: 'ok', requests: [], closed: 0 };
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    const json = body ? JSON.parse(body) : null;
    mock.requests.push({ method: req.method, path: req.url, headers: req.headers, body: json });
    res.on('close', () => { if (!res.writableFinished) mock.closed++; });
    const send = (status, value, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(typeof value === 'string' ? value : JSON.stringify(value)); };
    const sent = req.headers[authHeader] ?? '';
    // Like some real APIs, the error text repeats the key: Girru must never show or log it.
    const refuse = (status, headers) => send(status, { error: { message: `Problem with ${sent}`, code: status } }, headers);

    if (sent !== (authHeader === 'authorization' ? `Bearer ${GOOD_KEY}` : GOOD_KEY)) return refuse(401);
    switch (mock.mode) {
      case 'forbidden': return refuse(403);
      case 'no-credit': return refuse(402);
      case 'rate-limit': return refuse(429, { 'Retry-After': '7' });
      case 'server-error': return refuse(503);
      case 'redirect': res.writeHead(307, { Location: 'https://other-host.example/v1/models' }); return res.end();
      case 'hang': return; // never answers
      case 'drop': return req.socket.destroy();
    }

    if (req.method === 'GET' && req.url === '/v1/models') {
      if (mock.mode === 'models-html') return send(200, '<html>login</html>', { 'Content-Type': 'text/html' });
      if (mock.mode === 'models-odd') return send(200, { data: [
        { id: 'example/small-chat', name: 'Small\u202e chat' }, { id: 'example/small-chat' }, { id: '../../etc/passwd' }, { id: '<b>x</b>' }, { id: 5 }, null, { id: 'x'.repeat(200) }] });
      if (mock.mode === 'models-huge') return send(200, { data: [{ id: 'a', pad: 'x'.repeat(5 * 1024 * 1024) }] });
      return send(200, { object: 'list', data: [{ id: 'example/small-chat', name: 'Small chat', context_length: 32768 }, { id: 'example/large-chat:free' }] });
    }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return refuse(404);
    if (!json?.model?.startsWith('example/')) return refuse(404);
    if (json.stream !== true) return refuse(400);

    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    const event = (v) => res.write(`data: ${typeof v === 'string' ? v : JSON.stringify(v)}\n\n`);
    if (mock.mode === 'stall') { event(chunk({ content: 'Hel' })); return; } // starts, then goes silent
    if (mock.mode === 'cut') { event(chunk({ content: 'Hel' })); await wait(20); return res.end(); }
    if (mock.mode === 'error-inside') { event(chunk({ content: 'Hel' })); event({ error: { message: `Problem with ${sent}`, code: 429 } }); return res.end(); }
    if (mock.mode === 'broken-json') { event('{"choices":[{'); return res.end(); }

    if (mock.mode === 'foreign-tool') {
      event(chunk({ tool_calls: [{ index: 0, id: 'c1', function: { name: 'delete_everything', arguments: '{}' } }] }, 'tool_calls'));
      event('[DONE]');
      return res.end();
    }
    if (json.tools?.length) {
      // Two calls at once, their arguments in pieces and mixed.
      const name = json.tools[0].function.name;
      event(chunk({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name, arguments: '{"city":' } }] }));
      event(chunk({ tool_calls: [{ index: 1, id: 'c2', type: 'function', function: { name, arguments: '{"city":"Graz"' } }] }));
      event(chunk({ tool_calls: [{ index: 0, function: { arguments: '"Wien"}' } }, { index: 1, function: { arguments: '}' } }] }));
      event(chunk({}, 'tool_calls'));
    } else {
      // A comment line, Windows line ends, and text cut in the middle of a character.
      res.write(': keep-alive\r\n\r\n');
      event(chunk({ role: 'assistant', reasoning_content: 'Short greeting.' }));
      const bytes = Buffer.from(`data: ${JSON.stringify(chunk({ content: 'Grüß dich, مرحبا' }))}\r\n\r\n`);
      const cut = bytes.indexOf(Buffer.from('ü')) + 1;
      res.write(bytes.subarray(0, cut)); await wait(10); res.write(bytes.subarray(cut));
      event(chunk({}, 'stop'));
    }
    event({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 5 } });
    event('[DONE]');
    res.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return Object.assign(mock, {
    origin,
    /** A fetch that sends the manifest's own https host to this mock and refuses every other address. */
    fetchFor(manifest) {
      const allowed = new URL(manifest.api.baseUrl).origin;
      return (url, init) => {
        const u = new URL(url);
        if (u.origin !== allowed) throw new Error(`The test tried to reach ${u.origin}`);
        return fetch(`${origin}${u.pathname}${u.search}`, { ...init, redirect: 'manual' });
      };
    },
    close: () => new Promise((done) => { server.closeAllConnections(); server.close(done); }),
  });
}
