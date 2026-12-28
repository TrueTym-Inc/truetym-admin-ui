import { requireImageIdentity } from '@/features/image-library/server/auth';
import { imageError, imageJson } from '@/features/image-library/server/http';
import { limitImageRequests } from '@/features/image-library/server/rate-limit';
import { listImages, uploadImage } from '@/features/image-library/server/storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request): Promise<Response> {
  try {
    const identity = await requireImageIdentity(request);
    limitImageRequests(identity.id, false);
    return imageJson(await listImages(new URL(request.url), request.signal));
  } catch (error) {
    return imageError(error);
  }
}

export async function POST(request: Request): Promise<Response> {
  try {
    const identity = await requireImageIdentity(request, true);
    limitImageRequests(identity.id, true);
    return imageJson({ image: await uploadImage(request, identity.id) }, 201);
  } catch (error) {
    return imageError(error);
  }
}
