import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { RawEventForm } from './RawEventForm';

vi.mock('../../api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../api')>();
  return { ...actual, api: { ...actual.api, publish: vi.fn() } };
});

const publish = vi.mocked(api.publish);

async function openWithPayload(text: string) {
  const onLog = vi.fn();
  const user = userEvent.setup();
  render(<RawEventForm onLog={onLog} />);
  expect(screen.queryByRole('textbox')).toBeNull();

  await user.click(screen.getByRole('button', { name: /Произвольное событие/ }));
  const textarea = screen.getByRole('textbox');
  await user.clear(textarea);
  // paste, а не type: в user.type фигурные скобки означают клавиши
  await user.click(textarea);
  await user.paste(text);
  return { onLog, user };
}

describe('RawEventForm', () => {
  beforeEach(() => {
    publish.mockResolvedValue({ published: 1 });
  });

  it('sends invalid JSON as a string', async () => {
    const { user, onLog } = await openWithPayload('{ not json');
    await user.selectOptions(screen.getByRole('combobox'), 'bet.rollback');
    await user.click(screen.getByRole('button', { name: 'Отправить' }));

    expect(publish).toHaveBeenCalledWith('bet.rollback', '{ not json');
    await waitFor(() => expect(onLog).toHaveBeenCalledWith('bet.rollback: произвольный payload отправлен'));
  });
});
