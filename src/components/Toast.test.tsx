import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, act } from '@testing-library/react';
import { ToastProvider, useToast } from './Toast';

const MESSAGE = 'Added to the Inbox: "Call the supplier"';

function Trigger() {
  const toast = useToast();
  return <button onClick={() => toast.show(MESSAGE)}>go</button>;
}

afterEach(() => vi.useRealTimers());

describe('ToastProvider', () => {
  it('shows a message as a status and removes it after four seconds', () => {
    vi.useFakeTimers();
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>
    );
    expect(screen.queryByRole('status')).toBeNull();
    act(() => screen.getByText('go').click());
    expect(screen.getByRole('status')).toHaveTextContent(MESSAGE);
    act(() => vi.advanceTimersByTime(4000));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('keeps the newest three, so a run of ticks never fills the screen', () => {
    let count = 0;
    const Many = () => {
      const toast = useToast();
      return <button onClick={() => toast.show(`Done ${(count += 1)}`)}>go</button>;
    };
    render(<ToastProvider><Many /></ToastProvider>);
    for (let press = 0; press < 5; press += 1) act(() => screen.getByText('go').click());
    expect(screen.getAllByRole('status').map((toast) => toast.textContent)).toEqual(['Done 3', 'Done 4', 'Done 5']);
  });
});
