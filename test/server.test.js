'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const server = require('../server.js');

function get(port, path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path, method }, res => {
      let body = '';
      res.on('data', c => { body += c; });
      res.on('end', () => resolve({ status: res.statusCode, body, headers: res.headers }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('server allow-list: only public assets + healthz, traversal/dotfiles blocked', async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    for (const path of ['/', '/index.html', '/styles.css', '/core.js', '/app.js']) {
      const r = await get(port, path);
      assert.equal(r.status, 200, path);
      assert.ok(r.body.length > 0, path);
    }
    assert.equal((await get(port, '/healthz')).body, 'ok');
    const blocked = [
      '/server.js', '/package.json', '/README.md', '/test/core.test.js',
      '/.env', '/.git/config', '/..%2f..%2fetc%2fpasswd',
      '/%2e%2e%2fwandertailor-secret%2ffile', '/%2e%2e%2fserver.js',
      '/core.js%00.png', '/index.html/extra',
    ];
    for (const path of blocked) {
      const r = await get(port, path);
      assert.equal(r.status, 404, path + ' -> ' + r.status);
    }
    assert.equal((await get(port, '/', 'POST')).status, 405);
    assert.equal((await get(port, '/', 'HEAD')).status, 200);
  } finally {
    await new Promise(r => server.close(r));
  }
});
