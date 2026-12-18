import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, TournamentInfo } from '../../api';
import { SettleForm } from './SettleForm';

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>();
  return { ...actual, api: { ...actual.api, publish: vi.fn() } };
});

const publish = vi.mocked(api.publish);

const info: TournamentInfo = {
  currencies: [
    { code: 'USD', rateToUsd: '1' },
    { code: 'EUR', rateToUsd: '1.1' },
  ],
  startsAt: null,
  endsAt: null,
  leaderboardSize: 100,
  devProducerEnabled: true,
};

const betIdInput = () => screen.getByLabelText<HTMLInputElement>(/^betId/, { selector: 'input' });

function setup(playerId = 'player-7') {
  const onLog = vi.fn();
  const user = userEvent.setup();
  const view = render(<SettleForm info={info} playerId={playerId} onLog={onLog} />);
  return { onLog, user, ...view };
}

async function submitBet(user: ReturnType<typeof userEvent.setup>) {
  const betId = betIdInput().value;
  await user.click(screen.getByRole('button', { name: 'Отправить' }));
  await screen.findByRole('heading', { name: 'Отправленные' });
  return betId;
}

describe('SettleForm', () => {
  beforeEach(() => {
    publish.mockResolvedValue({ published: 1 });
  });

  it('publishes bet.settled, shows the bet under "Sent" and generates a new betId', async () => {
    const { user, onLog } = setup();
    const betId = await submitBet(user);

    expect(publish).toHaveBeenCalledWith('bet.settled', {
      betId,
      playerId: 'player-7',
      currency: 'USD',
      stake: '10',
      winAmount: '25',
      settledAt: expect.any(String),
    });
    expect(onLog).toHaveBeenCalledWith(expect.stringContaining('bet.settled'));
    const row = screen.getByTitle(betId).closest('li')!;
    expect(within(row).getByText('player-7')).toBeTruthy();
    expect(betIdInput().value).not.toBe(betId);
  });

  it('"roll back" publishes bet.rollback and strikes the bet through', async () => {
    const { user, onLog } = setup();
    const betId = await submitBet(user);

    await user.click(screen.getByRole('button', { name: 'откатить' }));

    await screen.findByRole('button', { name: 'ещё раз' });
    expect(publish).toHaveBeenLastCalledWith('bet.rollback', { betId, rolledBackAt: expect.any(String) });
    expect(screen.getByTitle(betId).closest('li')!.className).toBe('rolled');
    expect(onLog).toHaveBeenLastCalledWith(expect.stringMatching(/^bet\.rollback /));
  });

  it('logs an API error with kind=error and keeps the betId', async () => {
    publish.mockRejectedValue(new Error('503: broker down'));
    const { user, onLog } = setup();
    const betId = betIdInput().value;

    await user.click(screen.getByRole('button', { name: 'Отправить' }));

    await waitFor(() => expect(onLog).toHaveBeenCalledWith('bet.settled: 503: broker down', 'error'));
    expect(screen.queryByRole('heading', { name: 'Отправленные' })).toBeNull();
    expect(betIdInput().value).toBe(betId);
  });
});
