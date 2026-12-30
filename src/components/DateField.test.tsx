import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { DateField } from './DateField';

describe('DateField', () => {
  it('is a date field that shows its day in words, and passes a change on', () => {
    const onChange = vi.fn();
    const { container, rerender } = render(<DateField aria-label="Due date" value="2020-12-25" onChange={onChange} />);
    const field = screen.getByLabelText('Due date');
    expect(field).toHaveAttribute('type', 'date');
    expect(container.querySelector('[data-day]')).toHaveAttribute('data-day', 'Fri 25 Dec 2020');
    fireEvent.change(field, { target: { value: '2020-12-26' } });
    expect(onChange).toHaveBeenCalledTimes(1);
    rerender(<DateField aria-label="Due date" value="" onChange={onChange} />);
    expect(container.querySelector('[data-day]')).toHaveAttribute('data-day', 'Pick a day');
  });
});
