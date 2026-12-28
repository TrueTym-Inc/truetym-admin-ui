export class ImageLibraryError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function readLimited(request: Request, maximum: number): Promise<Uint8Array> {
  if (Number(request.headers.get('Content-Length')) > maximum) {
    throw new ImageLibraryError(413, 'Images must be 10 MiB or smaller.');
  }
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw new ImageLibraryError(413, 'Images must be 10 MiB or smaller.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.length;
  }
  return result;
}

export function imageJson(body: unknown, status = 200): Response {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export function imageError(error: unknown): Response {
  if (error instanceof ImageLibraryError) return imageJson({ error: error.message }, error.status);
  // Never log credentials, token payloads, image bytes, or provider error messages.
  console.error('Image library request failed', {
    type: error instanceof Error ? error.name : 'UnknownError',
  });
  return imageJson(
    { error: 'The image library is temporarily unavailable. Please try again.' },
    503,
  );
}
