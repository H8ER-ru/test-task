import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { TournamentInfo } from '../api';
import { EventPanel } from './EventPanel';

const info = (devProducerEnabled: boolean): TournamentInfo => ({
  currencies: [{ code: 'USD', rateToUsd: '1' }],
  startsAt: null,
  endsAt: null,
  leaderboardSize: 100,
  devProducerEnabled,
});

describe('EventPanel', () => {
  it('shows a CLI hint instead of the forms when the dev producer is disabled', () => {
    render(<EventPanel info={info(false)} playerId="p1" log={[]} onLog={vi.fn()} />);

    expect(screen.getByText(/Dev-продюсер выключен/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Ставка · bet.settled' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Журнал' })).toBeNull();
  });
});
