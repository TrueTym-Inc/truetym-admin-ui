import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requireImageIdentity } from '@/features/image-library/server/auth';
import { SignJWT } from 'jose';

const secret = 'local-test-only-image-library-secret-123456';
process.env.IMAGE_LIBRARY_JWT_SECRET = secret;
process.env.IMAGE_LIBRARY_APP_ORIGIN = 'http://localhost:3000';
delete process.env.IMAGE_LIBRARY_JWT_ISSUER;
delete process.env.IMAGE_LIBRARY_JWT_AUDIENCE;

async function token(role = 'admin', expiry: string | number = '1h', signingSecret = secret) {
  return new SignJWT({ userId: 'admin-123', role })
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiry)
    .sign(new TextEncoder().encode(signingSecret));
}
function request(jwt: string, origin = 'http://localhost:3000') {
  return new Request('http://localhost:3000/api/image-library', {
    headers: { Authorization: `Bearer ${jwt}`, Origin: origin },
  });
}

test('accepts a correctly signed admin session', async () => {
  assert.deepEqual(await requireImageIdentity(request(await token())), {
    id: 'admin-123',
    role: 'admin',
  });
});
test('does not accept an OTP cookie as API authentication', async () => {
  await assert.rejects(
    requireImageIdentity(
      new Request('http://localhost/api/image-library', {
        headers: { Cookie: 'otpVerified=true; authToken=unverified' },
      }),
    ),
    { status: 401 },
  );
});
test('rejects expired sessions and signatures from a different backend', async () => {
  await assert.rejects(requireImageIdentity(request(await token('admin', 1))), { status: 401 });
  await assert.rejects(
    requireImageIdentity(request(await token('admin', '1h', 'different-test-secret'))),
    { status: 401 },
  );
});
test('view-only users can read but cannot upload', async () => {
  const req = request(await token('view_only'));
  assert.equal((await requireImageIdentity(req)).role, 'view_only');
  await assert.rejects(requireImageIdentity(req, true), { status: 403 });
});
test('rejects unknown roles and cross-origin uploads', async () => {
  await assert.rejects(requireImageIdentity(request(await token('employee'))), { status: 403 });
  await assert.rejects(
    requireImageIdentity(request(await token(), 'https://other.example'), true),
    { status: 403 },
  );
});
test('fails closed when server authentication configuration is missing', async () => {
  const jwt = await token();
  delete process.env.IMAGE_LIBRARY_JWT_SECRET;
  try {
    await assert.rejects(requireImageIdentity(request(jwt)), { status: 503 });
  } finally {
    process.env.IMAGE_LIBRARY_JWT_SECRET = secret;
  }
});
