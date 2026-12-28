import { ImageApiError, uploadImage } from '@/features/image-library/client/api';
import { UploadPanel } from '@/features/image-library/components/upload-panel';
import type { ImageItem } from '@/features/image-library/contracts';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';

jest.mock('@/features/image-library/client/api', () => ({
  ...jest.requireActual('@/features/image-library/client/api'),
  uploadImage: jest.fn(),
}));
jest.mock('sonner', () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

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
  fireEvent.click(screen.getByRole('button', { name: /^Upload images/ }));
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
  expect(screen.queryByRole('button', { name: /^Upload images/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear queue' }));
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:local-preview');
});

test('a completed 20-file batch never prevents selecting and uploading another file', async () => {
  upload.mockResolvedValue(image);
  render(
    <UploadPanel
      token="test-token"
      onUploaded={jest.fn().mockResolvedValue(undefined)}
      onUnauthorized={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: {
      files: Array.from({ length: 20 }, (_, n) => new File(['png'], `${n}.png`)),
    },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Upload images (20)' }));
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Copy URL' })).toHaveLength(20));
  expect(screen.queryByRole('button', { name: /^Upload images/ })).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'next.png')] },
  });
  expect(screen.getByRole('button', { name: 'Upload images (1)' })).toBeEnabled();
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(20);
  fireEvent.click(screen.getByRole('button', { name: 'Upload images (1)' }));
  await waitFor(() => expect(upload).toHaveBeenCalledTimes(21));
});

test('reports partial failure, offers retry, and reselecting a rejected file makes it pending', async () => {
  const rejected = new File(['png'], 'large.png');
  upload
    .mockResolvedValueOnce(image)
    .mockRejectedValueOnce(new ImageApiError(413, 'The server rejected this file as too large.'));
  render(
    <UploadPanel
      token="test-token"
      onUploaded={jest.fn().mockResolvedValue(undefined)}
      onUnauthorized={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png'), rejected] },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Upload images/ }));
  await waitFor(() => expect(toast.warning).toHaveBeenCalledWith('1 uploaded, 1 failed.'));
  expect(screen.getByText('The server rejected this file as too large.')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Retry failed (1)' })).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Choose images'), { target: { files: [rejected] } });
  expect(screen.getByRole('button', { name: 'Upload images (1)' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: /^Retry failed/ })).not.toBeInTheDocument();
  expect(upload).toHaveBeenCalledTimes(2);
});

test('an unconfirmed upload cannot be retried until the user checks the library', async () => {
  upload.mockRejectedValueOnce(new ImageApiError(0, 'Connection lost. Check the library.', true));
  const refresh = jest.fn().mockResolvedValue(undefined);
  render(<UploadPanel token="test-token" onUploaded={refresh} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Upload images/ }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Retry' })).toBeDisabled();
  expect(screen.queryByRole('button', { name: /^Retry failed/ })).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('I checked the library; this image is missing.'));
  expect(screen.getByRole('button', { name: 'Retry' })).toBeEnabled();
  expect(upload).toHaveBeenCalledTimes(1);
  upload.mockResolvedValueOnce(image);
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Copy URL' })).toBeInTheDocument());
});

test('library refresh latency and failure do not lock or invalidate a successful upload', async () => {
  upload.mockResolvedValueOnce(image);
  let failRefresh!: (error: Error) => void;
  const refresh = jest.fn(
    () =>
      new Promise<void>((_, reject) => {
        failRefresh = reject;
      }),
  );
  render(<UploadPanel token="test-token" onUploaded={refresh} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Upload images/ }));
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(screen.getByRole('button', { name: 'Copy URL' })).toBeInTheDocument();
  expect(screen.getByLabelText('Choose images')).toBeEnabled();
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'two.png')] },
  });
  expect(screen.getByRole('button', { name: 'Upload images (1)' })).toBeEnabled();
  await act(async () => failRefresh(new Error('List unavailable')));
  expect(screen.getByRole('alert')).toHaveTextContent('Saved images do not need uploading again');
  expect(upload).toHaveBeenCalledTimes(1);
});

test('rejects over-limit files before making an upload request and shows their size', () => {
  render(<UploadPanel token="test-token" onUploaded={jest.fn()} onUnauthorized={jest.fn()} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'too-large.png')] },
  });
  expect(upload).not.toHaveBeenCalled();
  expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('up to 10 MiB'));
  expect(screen.getByRole('alert')).toHaveTextContent('too-large.png');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss file selection errors' }));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Upload images/ })).not.toBeInTheDocument();
});

test('collapsing the queue preserves selected files and upload readiness', async () => {
  upload.mockResolvedValueOnce(image);
  render(
    <UploadPanel
      token="test-token"
      onUploaded={jest.fn().mockResolvedValue(undefined)}
      onUnauthorized={jest.fn()}
    />,
  );
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Hide files' }));
  expect(screen.getByRole('button', { name: 'Show files' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  expect(screen.getByRole('button', { name: 'Upload images (1)' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Show files' }));
  expect(screen.getByText('one.png')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Upload images (1)' }));
  await screen.findByRole('button', { name: 'Copy URL' });
  expect(upload).toHaveBeenCalledTimes(1);
});

test('expired authentication stops the batch and prompts sign-in once', async () => {
  upload.mockRejectedValueOnce(new ImageApiError(401, 'Sign in again.'));
  const unauthorized = jest.fn();
  render(<UploadPanel token="test-token" onUploaded={jest.fn()} onUnauthorized={unauthorized} />);
  fireEvent.change(screen.getByLabelText('Choose images'), {
    target: { files: [new File(['png'], 'one.png'), new File(['png'], 'two.png')] },
  });
  fireEvent.click(screen.getByRole('button', { name: /^Upload images/ }));
  await waitFor(() => expect(unauthorized).toHaveBeenCalledTimes(1));
  expect(upload).toHaveBeenCalledTimes(1);
});
