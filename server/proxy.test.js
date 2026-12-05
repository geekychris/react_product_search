// Run with: node --test server/proxy.test.js
// Black-box test: starts a fake "OpenSearch" and the real proxy, then checks
// which requests reach the upstream.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

let upstream, proxy, proxyPort;
const seen = [];

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const call = (method, p, body) =>
  new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port: proxyPort, method, path: p, headers: { 'content-type': 'application/json' } },
      (res) => { res.resume(); res.on('end', () => resolve(res.statusCode)); }
    );
    req.on('error', reject);
    req.end(body);
  });

before(async () => {
  upstream = http.createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    res.setHeader('content-type', 'application/json');
    res.end('{"ok":true}');
  });
  await new Promise((r) => upstream.listen(0, '127.0.0.1', r));
  proxyPort = await freePort();
  proxy = spawn(process.execPath, [path.join(__dirname, 'index.js')], {
    env: {
      ...process.env,
      PORT: String(proxyPort),
      OPENSEARCH_URL: `http://127.0.0.1:${upstream.address().port}`,
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i++) {
    try { await call('GET', '/healthz'); return; } catch { await new Promise((r) => setTimeout(r, 100)); }
  }
  throw new Error('proxy did not start');
});

after(() => { proxy && proxy.kill(); upstream && upstream.close(); });

const refused = [
  ['DELETE', '/api/products'],
  ['DELETE', '/api/products/_doc/1'],
  ['PUT', '/api/products/_doc/1'],
  ['GET', '/api/_cluster/settings'],
  ['PUT', '/api/_cluster/settings'],
  ['GET', '/api/_cat/indices'],
  ['POST', '/api/products/_delete_by_query'],
  ['POST', '/api/other-index/_search'],
];

for (const [method, p] of refused) {
  test(`refuses ${method} ${p}`, async () => {
    seen.length = 0;
    const status = await call(method, p, method === 'GET' ? undefined : '{}');
    assert.ok(status >= 400 && status < 500, `expected 4xx, got ${status}`);
    assert.deepStrictEqual(seen, [], `request reached OpenSearch: ${seen}`);
  });
}

test('still forwards POST /api/products/_search', async () => {
  seen.length = 0;
  const status = await call('POST', '/api/products/_search', '{"query":{"match_all":{}}}');
  assert.strictEqual(status, 200);
  assert.deepStrictEqual(seen, ['POST /products/_search']);
});
