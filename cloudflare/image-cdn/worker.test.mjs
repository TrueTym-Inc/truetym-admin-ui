import assert from 'node:assert/strict';
import { test } from 'node:test';

import worker from './worker.mjs';

const path = '/m/8202209362246-5bf84ada-980d-49f2-8e2d-6caa013ba308/truetym-logo.webp';
const origin = 'https://cdn.truetym.com';
const env = {
  CDN_ORIGIN: origin,
  IMAGES: {
    async get(key) {
      assert.equal(key, 'website-images/' + path.slice(3));
      return {
        size: 3,
        httpEtag: '"etag-1"',
        httpMetadata: { contentType: 'image/webp' },
        body: new Uint8Array([1, 2, 3]),
      };
    },
    async head(key) {
      return this.get(key);
    },
  },
};
const ctx = { waitUntil() {} };
globalThis.caches = {
  default: {
    async match() {
      return undefined;
    },
    async put() {},
  },
};

test('serves original bytes with immutable caching, HEAD and ETag support', async () => {
  const response = await worker.fetch(new Request(origin + path), env, ctx);
  assert.equal(response.status, 200);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new Uint8Array([1, 2, 3]));
  assert.match(response.headers.get('Cache-Control'), /31536000, immutable/);
  const head = await worker.fetch(new Request(origin + path, { method: 'HEAD' }), env, ctx);
  assert.equal(await head.text(), '');
  assert.equal(head.headers.get('Content-Length'), '3');
  const conditional = await worker.fetch(
    new Request(origin + path, { headers: { 'If-None-Match': '"etag-1"' } }),
    env,
    ctx,
  );
  assert.equal(conditional.status, 304);
});
test('does not expose the upload UI, APIs, shared cache or other hostnames', async () => {
  for (const pathname of ['/', '/api/images', '/cache/private', '/m/../../private']) {
    assert.equal((await worker.fetch(new Request(origin + pathname), env, ctx)).status, 404);
  }
  assert.equal(
    (await worker.fetch(new Request('https://upload.truetym.com' + path), env, ctx)).status,
    404,
  );
  assert.equal(
    (await worker.fetch(new Request(origin + path, { method: 'POST' }), env, ctx)).status,
    405,
  );
});
test('retains old public image redirects', async () => {
  const response = await worker.fetch(
    new Request(origin + '/website-images/' + path.slice(3)),
    env,
    ctx,
  );
  assert.equal(response.status, 301);
  assert.equal(response.headers.get('Location'), origin + path);
});
