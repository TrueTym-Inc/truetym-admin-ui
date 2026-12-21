// CDN-only successor to truetym-upload. No login, upload API, listing, or static UI.
const PREFIX = 'website-images/';
const TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']);
const validKey = (key) =>
  /^website-images\/\d{13}-[a-f0-9-]{36}\/[a-zA-Z0-9-]+\.(jpg|png|webp|gif|avif)$/.test(key);
const pathFor = (key) => '/m/' + key.slice(PREFIX.length);

export default {
  async fetch(request, env, context) {
    const url = new URL(request.url);
    const error = (status) =>
      new Response(status === 404 ? 'Image not found.' : 'Image request failed.', {
        status,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      });
    if (url.origin !== env.CDN_ORIGIN) return error(404);
    if (!['GET', 'HEAD'].includes(request.method)) return error(405);
    const legacy = url.pathname.slice(1);
    if (validKey(legacy)) return Response.redirect(env.CDN_ORIGIN + pathFor(legacy), 301);
    if (!url.pathname.startsWith('/m/')) return error(404);
    const key = PREFIX + url.pathname.slice(3);
    if (!validKey(key)) return error(404);
    try {
      const cacheKey = new Request(env.CDN_ORIGIN + pathFor(key));
      const canCache = !request.headers.has('Range');
      if (canCache) {
        const cached = await caches.default.match(cacheKey);
        if (cached) {
          if (request.headers.get('If-None-Match') === cached.headers.get('ETag'))
            return new Response(null, { status: 304, headers: cached.headers });
          return new Response(request.method === 'HEAD' ? null : cached.body, cached);
        }
      }
      const object =
        request.method === 'HEAD' ? await env.IMAGES.head(key) : await env.IMAGES.get(key);
      if (!object || !TYPES.has(object.httpMetadata?.contentType)) return error(404);
      const headers = new Headers({
        'Content-Type': object.httpMetadata.contentType,
        'Content-Length': String(object.size),
        'Content-Disposition': 'inline',
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: object.httpEtag,
        'Access-Control-Allow-Origin': '*',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Strict-Transport-Security': 'max-age=31536000',
      });
      if (request.headers.get('If-None-Match') === object.httpEtag)
        return new Response(null, { status: 304, headers });
      const response = new Response(request.method === 'HEAD' ? null : object.body, { headers });
      if (canCache && request.method === 'GET')
        context.waitUntil(caches.default.put(cacheKey, response.clone()));
      return response;
    } catch {
      return error(503);
    }
  },
};
