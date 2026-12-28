import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import { readLimited } from '@/features/image-library/server/http';
import {
  cleanFilename,
  imageKey,
  inspectImage,
  publicImagePath,
} from '@/features/image-library/server/images';
import { imageMetadataCache } from '@/features/image-library/server/metadata-cache';
import { limitImageRequests } from '@/features/image-library/server/rate-limit';
import { listImages, uploadImage } from '@/features/image-library/server/storage';
import {
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

process.env.IMAGE_LIBRARY_R2_ACCOUNT_ID = 'a'.repeat(32);
process.env.IMAGE_LIBRARY_R2_BUCKET = 'test-bucket-never-contacted';
process.env.IMAGE_LIBRARY_R2_ACCESS_KEY_ID = 'fake-test-access';
process.env.IMAGE_LIBRARY_R2_SECRET_ACCESS_KEY = 'fake-test-secret';
process.env.IMAGE_LIBRARY_CDN_ORIGIN = 'https://cdn.truetym.com';
const key = 'website-images/8202209362246-5bf84ada-980d-49f2-8e2d-6caa013ba308/truetym-logo.webp';
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1sAAAAASUVORK5CYII=',
  'base64',
);

beforeEach(() => imageMetadataCache.clear());

test('keeps existing permanent URLs and validates file content', () => {
  assert.equal(publicImagePath(key), '/m/' + key.slice('website-images/'.length));
  assert.match(imageKey('logo.png', 'png'), /^website-images\//);
  assert.equal(inspectImage(png).type, 'image/png');
  assert.throws(() => inspectImage(Buffer.from('<svg></svg>')), { status: 415 });
  assert.throws(() => cleanFilename('%invalid'), { status: 400 });
  assert.throws(() => publicImagePath('../cache/private'), { status: 404 });
});
test('enforces the streamed byte limit even without Content-Length', async () => {
  const req = new Request('http://localhost', { method: 'POST', body: new Uint8Array(12) });
  await assert.rejects(readLimited(req, 10), { status: 413 });
});
test('bounds request windows and releases them on expiry', () => {
  for (let n = 0; n < 30; n++) limitImageRequests('test-limiter', true, 100);
  assert.throws(() => limitImageRequests('test-limiter', true, 101), { status: 429 });
  assert.doesNotThrow(() => limitImageRequests('test-limiter', true, 60_100));
});
test('lists only valid image keys and preserves metadata, search and cursor', async () => {
  const send = mock.method(S3Client.prototype, 'send', async (command: unknown) => {
    if (command instanceof ListObjectsV2Command) {
      assert.equal(command.input.Prefix, 'website-images/');
      assert.equal(command.input.ContinuationToken, 'previous');
      assert.equal(command.input.MaxKeys, 50);
      return { Contents: [{ Key: key }, { Key: 'cache/private' }], IsTruncated: false };
    }
    assert.ok(command instanceof HeadObjectCommand);
    assert.equal(command.input.Key, key);
    return {
      Metadata: {
        originalname: 'Team Logo.webp',
        uploadedby: 'original-user',
        uploadedat: '2026-12-17T00:00:00.000Z',
      },
      ContentLength: 123,
      ContentType: 'image/webp',
    };
  });
  try {
    const result = await listImages(
      new URL('http://localhost/api/image-library?q=TEAM&cursor=previous'),
    );
    assert.equal(result.images.length, 1);
    assert.equal(result.images[0].name, 'Team Logo.webp');
    assert.equal(result.images[0].uploadedBy, 'original-user');
    assert.equal(
      result.images[0].url,
      'https://cdn.truetym.com/m/' + key.slice('website-images/'.length),
    );
    assert.equal(result.cursor, null);
    assert.equal(result.searched, true);
  } finally {
    send.mock.restore();
  }
});
test('writes unchanged bytes under a new image key, without overwriting', async () => {
  const send = mock.method(S3Client.prototype, 'send', async (command: unknown) => {
    assert.ok(command instanceof PutObjectCommand);
    assert.equal(command.input.Bucket, 'test-bucket-never-contacted');
    assert.equal(command.input.IfNoneMatch, '*');
    assert.equal(command.input.ContentType, 'image/png');
    assert.equal(command.input.Metadata?.encoding, 'uri-v1');
    assert.equal(command.input.Metadata?.originalName, encodeURIComponent('Équipe.png'));
    assert.deepEqual(Buffer.from(command.input.Body as Uint8Array), png);
    assert.match(command.input.Key!, /^website-images\//);
    return {};
  });
  try {
    const image = await uploadImage(
      new Request('http://localhost/api/image-library', {
        method: 'POST',
        body: png,
        headers: { 'X-File-Name': encodeURIComponent('Équipe.png') },
      }),
      'admin-123',
    );
    assert.equal(image.uploadedBy, 'admin-123');
    assert.equal(image.name, 'Équipe.png');
    assert.match(image.url, /^https:\/\/cdn.truetym.com\/m\//);
    assert.equal(send.mock.callCount(), 1);
  } finally {
    send.mock.restore();
  }
});
test('invalid files are rejected before any storage call', async () => {
  const send = mock.method(S3Client.prototype, 'send', async () => {
    throw new Error('Must not contact storage');
  });
  try {
    await assert.rejects(
      uploadImage(
        new Request('http://localhost', {
          method: 'POST',
          body: '<svg/>',
          headers: { 'X-File-Name': 'image.png' },
        }),
        'admin-123',
      ),
      { status: 415 },
    );
    assert.equal(send.mock.callCount(), 0);
  } finally {
    send.mock.restore();
  }
});

test('search stops after 150 objects and reads at most five metadata records concurrently', async () => {
  let lists = 0;
  let reads = 0;
  let active = 0;
  let maximumActive = 0;
  const send = mock.method(S3Client.prototype, 'send', async (command: unknown) => {
    if (command instanceof ListObjectsV2Command) {
      lists++;
      assert.equal(command.input.Prefix, 'website-images/');
      return {
        Contents: Array.from({ length: 50 }, (_, n) => ({
          Key: imageKey(`image-${lists}-${n}.png`, 'png'),
        })),
        IsTruncated: true,
        NextContinuationToken: `next-${lists}`,
      };
    }
    assert.ok(command instanceof HeadObjectCommand);
    reads++;
    active++;
    maximumActive = Math.max(maximumActive, active);
    await new Promise((resolve) => setImmediate(resolve));
    active--;
    return { Metadata: { originalname: 'other.png' }, ContentLength: 3 };
  });
  try {
    const result = await listImages(new URL('http://localhost/api/image-library?q=no-match'));
    assert.equal(result.images.length, 0);
    assert.equal(result.cursor, 'next-3');
    assert.equal(lists, 3);
    assert.equal(reads, 150);
    assert.ok(maximumActive <= 5);
  } finally {
    send.mock.restore();
  }
});

test('warm searches reuse metadata but still read fresh keys and preserve original filename matching', async () => {
  let lists = 0;
  let heads = 0;
  const send = mock.method(S3Client.prototype, 'send', async (command: unknown) => {
    if (command instanceof ListObjectsV2Command) {
      lists++;
      return { Contents: [{ Key: key, ETag: 'same-etag', Size: 3 }], IsTruncated: false };
    }
    assert.ok(command instanceof HeadObjectCommand);
    heads++;
    return {
      Metadata: { originalname: 'Équipe logo.webp' },
      ContentLength: 3,
      ContentType: 'image/webp',
    };
  });
  try {
    const first = await listImages(new URL('http://localhost/api/image-library?q=Équipe'));
    const second = await listImages(new URL('http://localhost/api/image-library?q=logo'));
    assert.equal(first.images[0].name, 'Équipe logo.webp');
    assert.equal(second.images.length, 1);
    assert.equal(lists, 2);
    assert.equal(heads, 1);
  } finally {
    send.mock.restore();
  }
});

test('metadata cache expires, checks revisions and bounds memory', () => {
  const image = {
    key,
    name: 'logo.webp',
    size: 1,
    type: 'image/webp',
    url: 'https://cdn.truetym.com/m/image.webp',
    uploadedAt: '',
    uploadedBy: '',
  };
  imageMetadataCache.set('first', 'v1', image, 0);
  assert.equal(imageMetadataCache.get('first', 'v1', 59_999)?.key, key);
  assert.equal(imageMetadataCache.get('first', 'v1', 60_000), undefined);
  imageMetadataCache.set('first', 'v1', image, 1);
  assert.equal(imageMetadataCache.get('first', 'v2', 2), undefined);
  for (let n = 0; n <= 1000; n++) imageMetadataCache.set(String(n), 'v1', image, 3);
  assert.equal(imageMetadataCache.get('0', 'v1', 4), undefined);
  assert.equal(imageMetadataCache.get('1000', 'v1', 4)?.key, key);
});

test('an aborted listing stops before contacting storage', async () => {
  const send = mock.method(
    S3Client.prototype,
    'send',
    async (_command: unknown, options: { abortSignal?: AbortSignal }) => {
      options.abortSignal?.throwIfAborted();
      throw new Error('Expected aborted signal');
    },
  );
  const controller = new AbortController();
  controller.abort();
  try {
    await assert.rejects(
      listImages(new URL('http://localhost/api/image-library'), controller.signal),
      { name: 'AbortError' },
    );
  } finally {
    send.mock.restore();
  }
});
