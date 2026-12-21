import { AdminRole } from '@/constants/admin-role';
import { ImageLibraryError } from '@/features/image-library/server/http';
import { jwtVerify } from 'jose';

export interface ImageIdentity {
  id: string;
  role: AdminRole;
}

/** Validate backend-issued tokens. Never trust a decoded JWT or the OTP cookie alone. */
export async function requireImageIdentity(
  request: Request,
  write = false,
): Promise<ImageIdentity> {
  const authorization = request.headers.get('Authorization');
  const match = authorization?.match(/^Bearer ([^\s]+)$/);
  if (!match || match[1].length > 8192) {
    throw new ImageLibraryError(401, 'Sign in to the admin panel to use the image library.');
  }
  const secret = process.env.IMAGE_LIBRARY_JWT_SECRET;
  if (!secret) throw new ImageLibraryError(503, 'Image library authentication is not configured.');

  let identity: ImageIdentity;
  try {
    const { payload } = await jwtVerify(match[1], new TextEncoder().encode(secret), {
      algorithms: ['HS256'],
      requiredClaims: ['exp'],
      ...(process.env.IMAGE_LIBRARY_JWT_ISSUER
        ? { issuer: process.env.IMAGE_LIBRARY_JWT_ISSUER }
        : {}),
      ...(process.env.IMAGE_LIBRARY_JWT_AUDIENCE
        ? { audience: process.env.IMAGE_LIBRARY_JWT_AUDIENCE }
        : {}),
    });
    const id = payload.sub ?? payload.userId ?? payload.id;
    if (typeof id !== 'string' || !id || id.length > 180) throw new Error('Missing identity');
    if (!Object.values(AdminRole).includes(payload.role as AdminRole)) {
      throw new ImageLibraryError(403, 'An authorized admin panel role is required.');
    }
    identity = { id, role: payload.role as AdminRole };
  } catch (error) {
    if (error instanceof ImageLibraryError) throw error;
    throw new ImageLibraryError(401, 'Your session has expired. Sign in again.');
  }
  if (write && identity.role === AdminRole.VIEW_ONLY) {
    throw new ImageLibraryError(403, 'Your role can view images but cannot upload them.');
  }
  if (write) {
    const origin = process.env.IMAGE_LIBRARY_APP_ORIGIN;
    if (!origin) throw new ImageLibraryError(503, 'Image library origin is not configured.');
    if (request.headers.get('Origin') !== origin) {
      throw new ImageLibraryError(403, 'Request origin is not allowed.');
    }
  }
  return identity;
}
