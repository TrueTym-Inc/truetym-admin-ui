import { useState } from 'react';
import { LibraryToolbar } from '@/features/image-library/components/library-toolbar';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';

let top = 200;
let originalRect: typeof HTMLElement.prototype.getBoundingClientRect;

beforeEach(() => {
  top = 200;
  window.ResizeObserver = jest
    .fn()
    .mockImplementation(() => ({ observe: jest.fn(), disconnect: jest.fn() }));
  originalRect = HTMLElement.prototype.getBoundingClientRect;
  HTMLElement.prototype.getBoundingClientRect = () => ({
    top,
    bottom: top + 80,
    left: 300,
    right: 1200,
    width: 900,
    height: 80,
    x: 300,
    y: top,
    toJSON() {},
  });
});
afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = originalRect;
});

test('the same focused search field floats and returns to its anchor without losing the query', async () => {
  function Toolbar() {
    const [search, setSearch] = useState('');
    return (
      <LibraryToolbar
        search={search}
        onSearch={setSearch}
        count={150}
        fetching={false}
        onRefresh={jest.fn()}
        onTop={jest.fn()}
      />
    );
  }
  render(<Toolbar />);
  const field = screen.getByRole('searchbox');
  field.focus();
  fireEvent.change(field, { target: { value: 'logo' } });
  top = -100;
  act(() => {
    fireEvent.scroll(window);
  });
  await waitFor(() =>
    expect(screen.getByRole('button', { name: 'Back to top' })).toBeInTheDocument(),
  );
  expect(screen.getByRole('searchbox')).toBe(field);
  expect(field).toHaveFocus();
  expect(field).toHaveValue('logo');
  top = 200;
  act(() => {
    fireEvent.scroll(window);
  });
  await waitFor(() =>
    expect(screen.queryByRole('button', { name: 'Back to top' })).not.toBeInTheDocument(),
  );
  expect(field).toHaveFocus();
  fireEvent.keyDown(field, { key: 'Escape' });
  expect(field).toHaveValue('');
});
