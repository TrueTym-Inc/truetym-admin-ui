import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { ImageLibrary } from '@/features/image-library/components/image-library';
import { requireImageIdentity } from '@/features/image-library/server/auth';
import { ImageLibraryError } from '@/features/image-library/server/http';

export const metadata: Metadata = {
  title: 'Image Library | TrueTym Admin',
  robots: { index: false, follow: false },
};
export const dynamic = 'force-dynamic';

export default async function ImageLibraryPage() {
  const token = (await cookies()).get('authToken')?.value;
  if (!token) redirect('/login');
  try {
    const identity = await requireImageIdentity(
      new Request('http://internal/image-library', {
        headers: { Authorization: `Bearer ${token}` },
      }),
    );
    return <ImageLibrary userId={identity.id} role={identity.role} />;
  } catch (error) {
    if (error instanceof ImageLibraryError && error.status === 401) redirect('/login');
    if (!(error instanceof ImageLibraryError)) throw error;
    return (
      <div role="alert" className="p-6">
        <h1 className="text-xl font-semibold">Image Library</h1>
        <p className="mt-3">{error.message}</p>
      </div>
    );
  }
}
