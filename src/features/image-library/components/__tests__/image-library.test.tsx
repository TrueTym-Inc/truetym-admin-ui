import { AdminRole } from '@/constants/admin-role';
import { fetchImages } from '@/features/image-library/client/api';
import { ImageLibrary } from '@/features/image-library/components/image-library';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('next/navigation', () => ({ useRouter: () => ({ replace: jest.fn() }) }));
jest.mock('@/lib/auth-token', () => ({ getAuthToken: () => 'fake-token' }));
jest.mock('@/features/image-library/client/api', () => ({
  ...jest.requireActual('@/features/image-library/client/api'),
  fetchImages: jest.fn(),
}));
jest.mock('@/features/image-library/components/upload-panel', () => ({
  UploadPanel: ({ onUploaded }: { onUploaded: () => Promise<void> }) => (
    <button onClick={() => void onUploaded()}>Complete upload</button>
  ),
}));

const fetchLibrary = jest.mocked(fetchImages);
const clients: QueryClient[] = [];

function showLibrary(role = AdminRole.VIEW_ONLY) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  render(
    <QueryClientProvider client={client}>
      <ImageLibrary userId="test-user" role={role} />
    </QueryClientProvider>,
  );
  return client;
}

beforeEach(() => {
  window.ResizeObserver = jest
    .fn()
    .mockImplementation(() => ({ observe: jest.fn(), disconnect: jest.fn() }));
  fetchLibrary.mockReset();
  fetchLibrary.mockImplementation(async (_token, query) => ({
    images: [
      {
        key: `website-images/${query || 'all'}.png`,
        name: `${query || 'all'}.png`,
        size: 3,
        type: 'image/png',
        url: 'https://cdn.example.com/m/test.png',
        uploadedAt: '',
        uploadedBy: 'admin',
      },
    ],
    cursor: null,
    searched: Boolean(query),
  }));
});

afterEach(() => {
  clients.splice(0).forEach((client) => client.clear());
});

test('returning to a recent search uses its session cache rather than repeating the request', async () => {
  showLibrary();
  await screen.findByRole('heading', { name: 'all.png' });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'logo' } });
  expect(screen.getByText('Searching images…')).toBeInTheDocument();
  await screen.findByRole('heading', { name: 'logo.png' });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'banner' } });
  await screen.findByRole('heading', { name: 'banner.png' });
  expect(fetchLibrary).toHaveBeenCalledTimes(3);
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'logo' } });
  await screen.findByRole('heading', { name: 'logo.png' });
  expect(fetchLibrary).toHaveBeenCalledTimes(3);
});

test('upload completion refreshes the active query and offers to clear a filter hiding new files', async () => {
  showLibrary(AdminRole.ADMIN);
  await screen.findByRole('heading', { name: 'all.png' });
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'logo' } });
  await screen.findByRole('heading', { name: 'logo.png' });
  fireEvent.click(screen.getByRole('button', { name: 'Complete upload' }));
  await waitFor(() => expect(fetchLibrary).toHaveBeenCalledTimes(3));
  expect(screen.getByText(/Your search is still active/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear search to see all images' }));
  await screen.findByRole('heading', { name: 'all.png' });
  expect(screen.getByRole('searchbox')).toHaveValue('');
});
