import { describe, it, expect } from 'vitest';
import { screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import type { ReactElement } from 'react';
import { TomorrowCard } from './TomorrowCard';
import { renderWithProviders } from '../../test/render';
import { makeMustShip } from '../../test/fixtures';

const show = (ui: ReactElement) => renderWithProviders(<RouterProvider router={createMemoryRouter([{ path: '/', element: ui }])} />);

describe('TomorrowCard', () => {
  it('says tomorrow is ready, with what was picked or without', () => {
    const { unmount } = show(<TomorrowCard date="2026-09-30" mustShip={makeMustShip({ title: 'Price list approved' })} />);
    const card = screen.getByRole('region', { name: 'Tomorrow' });
    expect(within(card).getByRole('heading', { level: 2, name: 'Tomorrow is ready' })).toBeInTheDocument();
    expect(card).toHaveTextContent('Wednesday 30 September: Price list approved');
    unmount();
    show(<TomorrowCard date="2026-09-30" mustShip={null} />);
    expect(screen.getByText('Nothing picked for Wednesday 30 September yet')).toBeInTheDocument();
  });
});
