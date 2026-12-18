import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { SimulateForm } from './SimulateForm';

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>();
  return { ...actual, api: { ...actual.api, simulate: vi.fn() } };
});

const simulate = vi.mocked(api.simulate);

describe('SimulateForm', () => {
  it('sends simulation parameters as numbers', async () => {
    simulate.mockResolvedValue({ published: 55, settled: 50, rollback: 5 });
    const onLog = vi.fn();
    const user = userEvent.setup();
    render(<SimulateForm onLog={onLog} />);

    await user.clear(screen.getByLabelText('Ставок'));
    await user.type(screen.getByLabelText('Ставок'), '50');
    await user.clear(screen.getByLabelText('Доля откатов'));
    await user.type(screen.getByLabelText('Доля откатов'), '0.25');
    await user.click(screen.getByRole('button', { name: 'Сгенерировать' }));

    expect(simulate).toHaveBeenCalledWith({ count: 50, players: 30, rollbackRate: 0.25, duplicateRate: 0.05 });
    await waitFor(() => expect(onLog).toHaveBeenCalledWith('симуляция: 55 событий (settled 50, rollback 5)'));
  });
});
