import { fetchImages, ImageApiError, uploadImage } from '@/features/image-library/client/api';
import type { ImageItem } from '@/features/image-library/contracts';

const image: ImageItem = {
  key: 'website-images/test.png',
  name: 'test.png',
  size: 10,
  type: 'image/png',
  url: 'https://cdn.example.com/m/test.png',
  uploadedAt: '',
  uploadedBy: 'test-user',
};

function fakeUpload(
  status: number,
  responseText: string,
  event: 'load' | 'error' | 'timeout' = 'load',
) {
  const xhr = {
    status,
    responseText,
    upload: {},
    timeout: 0,
    open: jest.fn(),
    setRequestHeader: jest.fn(),
    onload: null as (() => void) | null,
    onerror: null as (() => void) | null,
    ontimeout: null as (() => void) | null,
    onabort: null as (() => void) | null,
    onloadend: null as (() => void) | null,
    send: jest.fn(() => {
      xhr[`on${event}`]?.();
      xhr.onloadend?.();
    }),
    abort: jest.fn(() => {
      xhr.onabort?.();
      xhr.onloadend?.();
    }),
  };
  jest.spyOn(window, 'XMLHttpRequest').mockImplementation(() => xhr as unknown as XMLHttpRequest);
  return xhr;
}

afterEach(() => jest.restoreAllMocks());

test.each([401, 403, 413, 429, 502, 503])(
  'preserves HTTP %i when a proxy sends HTML instead of JSON',
  async (status) => {
    fakeUpload(status, '<html>Proxy error</html>');
    const promise = uploadImage(
      new File(['x'], 'one.png'),
      'fake-token',
      jest.fn(),
      new AbortController().signal,
    );
    await expect(promise).rejects.toBeInstanceOf(ImageApiError);
    await expect(promise).rejects.toMatchObject({ status, outcomeUncertain: status >= 500 });
    if (status === 413) await expect(promise).rejects.toThrow('server upload limit');
    if (status === 429) await expect(promise).rejects.toThrow('Wait a minute');
  },
);

test.each(['<html>Login page</html>', '{}', '{"image":null}', '{"image":{"url":"invalid"}}'])(
  'treats a malformed successful response as unconfirmed, not uploaded',
  async (body) => {
    fakeUpload(200, body);
    await expect(
      uploadImage(new File(['x'], 'one.png'), 'fake', jest.fn(), new AbortController().signal),
    ).rejects.toMatchObject({ status: 200, outcomeUncertain: true });
  },
);

test.each(['error', 'timeout'] as const)(
  'does not pretend the upload definitely failed on %s',
  async (event) => {
    fakeUpload(0, '', event);
    await expect(
      uploadImage(new File(['x'], 'one.png'), 'fake', jest.fn(), new AbortController().signal),
    ).rejects.toMatchObject({ outcomeUncertain: true });
  },
);

test('accepts a valid image response and never sends an already aborted request', async () => {
  const xhr = fakeUpload(201, JSON.stringify({ image }));
  await expect(
    uploadImage(new File(['x'], 'one.png'), 'fake', jest.fn(), new AbortController().signal),
  ).resolves.toEqual(image);
  const controller = new AbortController();
  controller.abort();
  await expect(
    uploadImage(new File(['x'], 'one.png'), 'fake', jest.fn(), controller.signal),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(xhr.send).toHaveBeenCalledTimes(1);
});

test('list errors preserve the HTTP status even when the response is not JSON', async () => {
  const original = global.fetch;
  global.fetch = jest
    .fn()
    .mockResolvedValue({ ok: false, status: 401, text: async () => '<html>Unauthorized</html>' });
  try {
    await expect(
      fetchImages('fake', '', undefined, new AbortController().signal),
    ).rejects.toMatchObject({ status: 401 });
  } finally {
    global.fetch = original;
  }
});
