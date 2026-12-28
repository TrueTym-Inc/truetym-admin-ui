import type { ImageItem, ImagePage } from '@/features/image-library/contracts';
import { ImageLibraryError, readLimited } from '@/features/image-library/server/http';
import {
  cleanFilename,
  IMAGE_PREFIX,
  imageKey,
  inspectImage,
  MAX_IMAGE_BYTES,
  publicImagePath,
  validImageKey,
} from '@/features/image-library/server/images';
import { imageMetadataCache } from '@/features/image-library/server/metadata-cache';
import {
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new ImageLibraryError(503, 'Image storage is not configured.');
  return value;
}

function storage() {
  const account = required('IMAGE_LIBRARY_R2_ACCOUNT_ID');
  if (!/^[a-f0-9]{32}$/.test(account))
    throw new ImageLibraryError(503, 'Invalid image storage account.');
  const cdn = new URL(required('IMAGE_LIBRARY_CDN_ORIGIN'));
  if (
    cdn.protocol !== 'https:' ||
    cdn.username ||
    cdn.password ||
    cdn.pathname !== '/' ||
    cdn.search ||
    cdn.hash
  ) {
    throw new ImageLibraryError(503, 'Invalid CDN origin.');
  }
  return {
    client: new S3Client({
      region: 'auto',
      endpoint: `https://${account}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: required('IMAGE_LIBRARY_R2_ACCESS_KEY_ID'),
        secretAccessKey: required('IMAGE_LIBRARY_R2_SECRET_ACCESS_KEY'),
      },
      // Bounded retries; never retry uploads automatically.
      maxAttempts: 1,
    }),
    bucket: required('IMAGE_LIBRARY_R2_BUCKET'),
    cdn: cdn.origin,
    scope: `${account}/${required('IMAGE_LIBRARY_R2_BUCKET')}/${cdn.origin}`,
  };
}

function imageItem(
  key: string,
  size: number,
  metadata: Record<string, string>,
  type: string,
  date: Date | undefined,
  cdn: string,
): ImageItem {
  const decode = (value: string) =>
    metadata.encoding === 'uri-v1' ? decodeURIComponent(value) : value;
  return {
    key,
    name: decode(metadata.originalname || key.split('/').at(-1) || 'Image'),
    size,
    type,
    uploadedAt: metadata.uploadedat || date?.toISOString() || '',
    uploadedBy: decode(metadata.uploadedby || ''),
    url: cdn + publicImagePath(key),
  };
}

export async function listImages(url: URL, requestSignal?: AbortSignal): Promise<ImagePage> {
  const query = (url.searchParams.get('q') || '').trim().toLowerCase();
  let cursor = url.searchParams.get('cursor') || undefined;
  if (query.length > 100 || (cursor?.length || 0) > 2048) {
    throw new ImageLibraryError(400, 'Invalid search or page.');
  }
  const { client, bucket, cdn, scope } = storage();
  const images: ImageItem[] = [];
  const timeout = AbortSignal.timeout(30_000);
  const signal = requestSignal ? AbortSignal.any([requestSignal, timeout]) : timeout;
  try {
    for (let page = 0; page < (query ? 3 : 1); page++) {
      const result = await client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: IMAGE_PREFIX,
          MaxKeys: 50,
          ContinuationToken: cursor,
        }),
        { abortSignal: signal },
      );
      const objects = (result.Contents || []).filter(
        (object) => object.Key && validImageKey(object.Key),
      );
      // S3 lists do not include custom metadata. Bound metadata reads to five at a time.
      for (let offset = 0; offset < objects.length; offset += 5) {
        const items = await Promise.all(
          objects.slice(offset, offset + 5).map(async (object) => {
            signal.throwIfAborted();
            const cacheKey = `${scope}/${object.Key}`;
            const revision = JSON.stringify([
              object.ETag,
              object.Size,
              object.LastModified?.getTime(),
            ]);
            const cached = imageMetadataCache.get(cacheKey, revision);
            if (cached) return cached;
            try {
              const head = await client.send(
                new HeadObjectCommand({ Bucket: bucket, Key: object.Key! }),
                { abortSignal: signal },
              );
              const item = imageItem(
                object.Key!,
                head.ContentLength || 0,
                head.Metadata || {},
                head.ContentType || 'image/*',
                head.LastModified,
                cdn,
              );
              imageMetadataCache.set(cacheKey, revision, item);
              return item;
            } catch (error) {
              if (
                (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode ===
                404
              )
                return null;
              throw error;
            }
          }),
        );
        for (const item of items) {
          if (item && (!query || item.name.toLowerCase().includes(query))) images.push(item);
        }
      }
      cursor = result.IsTruncated ? result.NextContinuationToken : undefined;
      if (!cursor || images.length >= 50) break;
    }
    return { images, cursor: cursor || null, searched: Boolean(query) };
  } finally {
    client.destroy();
  }
}

export async function uploadImage(request: Request, userId: string): Promise<ImageItem> {
  const name = cleanFilename(request.headers.get('X-File-Name'));
  const bytes = await readLimited(request, MAX_IMAGE_BYTES);
  const image = inspectImage(bytes);
  const key = imageKey(name, image.extension);
  const { client, bucket, cdn } = storage();
  const uploadedAt = new Date().toISOString();
  try {
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: bytes,
        ContentType: image.type,
        CacheControl: 'public, max-age=31536000, immutable',
        ContentDisposition: 'inline',
        IfNoneMatch: '*',
        Metadata: {
          // S3 user metadata is carried in HTTP headers; encode non-ASCII names safely.
          encoding: 'uri-v1',
          originalName: encodeURIComponent(name),
          uploadedAt,
          uploadedBy: encodeURIComponent(userId),
          width: String(image.width),
          height: String(image.height),
        },
      }),
      { abortSignal: AbortSignal.timeout(30_000) },
    );
    return imageItem(
      key,
      bytes.length,
      { originalname: name, uploadedat: uploadedAt, uploadedby: userId },
      image.type,
      undefined,
      cdn,
    );
  } finally {
    client.destroy();
  }
}
