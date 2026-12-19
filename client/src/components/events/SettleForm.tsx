import { FormEvent, useState } from 'react';
import { api, newBetId, TournamentInfo } from '../../api';
import type { OnLog } from '../../types';
import {
  buildRollbackPayload,
  buildSettledPayload,
  normalizeSettleForm,
  previewPoints,
  SettleFormValues,
  short,
  validateSettleForm,
} from './eventPayloads';
import { SentBet, useSentBets } from './sentBets';
import { SentBetsList } from './SentBetsList';

interface Props {
  info: TournamentInfo | null;
  playerId: string;
  onLog: OnLog;
}

export function SettleForm({ info, playerId, onLog }: Props) {
  const [draft, setForm] = useState<SettleFormValues>({
    betId: newBetId(),
    playerId,
    currency: 'USD',
    stake: '10',
    winAmount: '25',
  });
  const { sent, add, markRolledBack } = useSentBets();
  const [busy, setBusy] = useState(false);

  // Пока playerId в форме не правили руками, он следует за X-Player-Id из шапки.
  // Вычисляем, а не синхронизируем через useEffect: без лишнего рендера и рассинхрона.
  const [playerTouched, setPlayerTouched] = useState(false);
  const form: SettleFormValues = playerTouched ? draft : { ...draft, playerId };

  const rate = info?.currencies.find((c) => c.code === form.currency)?.rateToUsd;
  const preview = previewPoints(form.winAmount, rate);
  const errors = validateSettleForm(form);
  const valid = Object.keys(errors).length === 0;
  // Ошибку поля показываем после первого ввода в него или после попытки отправить форму.
  const [touched, setTouched] = useState<Partial<Record<keyof SettleFormValues, boolean>>>({});
  const errorOf = (k: keyof SettleFormValues) => (touched[k] ? errors[k] : undefined);
  const fieldProps = (k: keyof SettleFormValues) => ({
    'aria-invalid': errorOf(k) ? true : undefined,
    'aria-describedby': errorOf(k) ? `settle-${k}-error` : undefined,
  });
  const fieldError = (k: keyof SettleFormValues) =>
    errorOf(k) && (
      <span id={`settle-${k}-error`} className="field-error">
        {errorOf(k)}
      </span>
    );

  const set = (k: keyof SettleFormValues) => (e: { target: { value: string } }) => {
    setTouched((t) => ({ ...t, [k]: true }));
    setForm((f) => ({ ...f, [k]: e.target.value }));
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!valid) {
      setTouched({ betId: true, playerId: true, stake: true, winAmount: true });
      return;
    }
    const bet = normalizeSettleForm(form);
    setBusy(true);
    try {
      await api.publish('bet.settled', buildSettledPayload(bet));
      // 202 значит «брокер принял», а не «очки начислены»: результат виден в лидерборде (или в DLQ).
      onLog(`bet.settled ${short(bet.betId)} · ${bet.playerId} · win ${bet.winAmount} ${bet.currency} → в очереди`);
      add(bet);
      setForm((f) => ({ ...f, betId: newBetId() }));
    } catch (err) {
      onLog(`bet.settled: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function rollback(betId: string) {
    try {
      await api.publish('bet.rollback', buildRollbackPayload(betId));
      onLog(`bet.rollback ${short(betId)}`);
      markRolledBack(betId);
    } catch (err) {
      onLog(`bet.rollback: ${(err as Error).message}`, 'error');
    }
  }

  async function resend(bet: SentBet) {
    try {
      await api.publish('bet.settled', buildSettledPayload(bet));
      onLog(`дубль bet.settled ${short(bet.betId)} (должен быть проигнорирован)`);
    } catch (err) {
      onLog(`bet.settled: ${(err as Error).message}`, 'error');
    }
  }

  return (
    <div className="card">
      <h2>Ставка · bet.settled</h2>
      <form className="form" onSubmit={submit} noValidate>
        <label className="wide">
          <span>betId</span>
          <div className="row">
            <input className="mono" value={form.betId} onChange={set('betId')} required {...fieldProps('betId')} />
            <button type="button" className="ghost" title="Новый ID" onClick={() => setForm((f) => ({ ...f, betId: newBetId() }))}>
              ↻
            </button>
          </div>
          {fieldError('betId')}
        </label>
        <label>
          <span>playerId</span>
          <input
            value={form.playerId}
            onChange={(e) => {
              setPlayerTouched(true);
              set('playerId')(e);
            }}
            required
            {...fieldProps('playerId')}
          />
          {fieldError('playerId')}
        </label>
        <label>
          <span>Валюта</span>
          <select value={form.currency} onChange={set('currency')}>
            {(info?.currencies ?? [{ code: 'USD', rateToUsd: '1' }]).map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.rateToUsd} USD)
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>stake</span>
          <input inputMode="decimal" value={form.stake} onChange={set('stake')} required {...fieldProps('stake')} />
          {fieldError('stake')}
        </label>
        <label>
          <span>winAmount</span>
          <input
            inputMode="decimal"
            value={form.winAmount}
            onChange={set('winAmount')}
            required
            {...fieldProps('winAmount')}
          />
          {fieldError('winAmount')}
        </label>
        <div className="wide row between">
          <span className="muted small">{preview !== null ? `≈ ${preview} очк.` : ''}</span>
          <button type="submit" disabled={busy || !valid}>
            Отправить
          </button>
        </div>
      </form>

      <SentBetsList sent={sent} onResend={resend} onRollback={rollback} />
    </div>
  );
}
