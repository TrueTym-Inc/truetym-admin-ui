import { uploadImage } from '@/features/image-library/client/api';
import { UploadPanel } from '@/features/image-library/components/upload-panel';
import type { ImageItem } from '@/features/image-library/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

jest.mock('@/features/image-library/client/api', () => ({
  ...jest.requireActual('@/features/image-library/client/api'),
  uploadImage: jest.fn(),
}));
jest.mock('sonner', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const upload = jest.mocked(uploadImage);
const image: ImageItem = {
  key: 'website-images/test.png',
  name: 'one.png',
  size: 10,
  type: 'image/png',
  url: 'https://cdn.truetym.com/m/test.png',
  uploadedAt: '',
  uploadedBy: 'admin',
};

beforeEach(() => {
  jest.clearAllMocks();
  let sequence = 0;
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    value: () => `test-${++sequence}`,
  });
  URL.createObjectURL = jest.fn(() => 'blob:local-preview');
  URL.revokeObjectURL = jest.fn();
});

test('uploads selected files serially, reports progress and refreshes the shared library', async () => {
  let finishFirst!: (value: ImageItem) => void;
  upload
    .mockImplementationOnce((_file, _token, progress) => {
      progress(50);
      return new Promise((resolve) => {
        finishFirst = resolve;
      });
    })
    .mockResolvedValueOnce({ ...image, name: 'two.png' });
  const refresh = jest.fn().mockResolvedValue(undefined);
  render(<UploadPanel token="test-token" onUploaded={refresh} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: {
      files: [
        new File(['one'], 'one.png', { type: 'image/png' }),
        new File(['two'], 'two.png', { type: 'image/png' }),
      ],
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Upload images' }));
  expect(upload).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Uploading 50%')).toBeInTheDocument();
  await act(async () => {
    finishFirst(image);
  });
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(upload).toHaveBeenCalledTimes(2);
  expect(screen.getAllByRole('button', { name: 'Copy URL' })).toHaveLength(2);
});

test('rejects unsupported files before upload and releases previews on clear', () => {
  render(<UploadPanel token="test-token" onUploaded={jest.fn()} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['<svg/>'], 'image.svg')] },
  });
  expect(upload).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Upload images' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear queue' }));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-preview');
});
