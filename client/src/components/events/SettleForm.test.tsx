import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { tournamentInfo } from '../../test/fixtures';
import { SettleForm } from './SettleForm';

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>();
  return { ...actual, api: { ...actual.api, publish: vi.fn() } };
});

const publish = vi.mocked(api.publish);

const info = tournamentInfo();

const betIdInput = () => screen.getByLabelText<HTMLInputElement>(/^betId/, { selector: 'input' });
const amountInput = (name: 'stake' | 'winAmount') =>
  screen.getByLabelText<HTMLInputElement>(new RegExp(`^${name}`), { selector: 'input' });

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

  it('accepts a comma as the decimal separator and publishes a normalized amount', async () => {
    const { user } = setup();
    await user.clear(amountInput('winAmount'));
    await user.type(amountInput('winAmount'), ' 10,5 ');
    await submitBet(user);

    expect(publish).toHaveBeenCalledWith('bet.settled', expect.objectContaining({ winAmount: '10.5' }));
  });

  it.each([
    ['stake', '-5', 'не может быть отрицательной'],
    ['winAmount', 'abc', 'до 8 знаков'],
    ['winAmount', '1.123456789', 'до 8 знаков'],
    ['stake', '', 'обязательное поле'],
  ] as const)('does not publish an invalid %s "%s"', async (field, value, message) => {
    const { user } = setup();
    await user.clear(amountInput(field));
    if (value) await user.type(amountInput(field), value);

    expect(screen.getByText(new RegExp(message))).toBeTruthy();
    expect(amountInput(field).getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(true);
    expect(publish).not.toHaveBeenCalled();
  });

  it('does not publish a blank playerId', async () => {
    const { user } = setup();
    const input = screen.getByLabelText<HTMLInputElement>(/^playerId/, { selector: 'input' });
    await user.clear(input);
    await user.type(input, '   ');

    expect(screen.getByText('обязательное поле')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Отправить' }).disabled).toBe(true);
  });
});
