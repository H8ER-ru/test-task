import { FormEvent, useEffect, useState } from 'react';
import { api, newBetId, TournamentInfo } from '../../api';
import type { OnLog } from '../../types';
import { buildRollbackPayload, buildSettledPayload, previewPoints, SettleFormValues, short } from './eventPayloads';
import { SentBet, useSentBets } from './sentBets';
import { SentBetsList } from './SentBetsList';

interface Props {
  info: TournamentInfo | null;
  playerId: string;
  onLog: OnLog;
}

export function SettleForm({ info, playerId, onLog }: Props) {
  const [form, setForm] = useState<SettleFormValues>({
    betId: newBetId(),
    playerId,
    currency: 'USD',
    stake: '10',
    winAmount: '25',
  });
  const { sent, add, markRolledBack } = useSentBets();
  const [busy, setBusy] = useState(false);

  const [playerTouched, setPlayerTouched] = useState(false);
  useEffect(() => {
    if (!playerTouched) setForm((f) => ({ ...f, playerId }));
  }, [playerId, playerTouched]);

  const rate = info?.currencies.find((c) => c.code === form.currency)?.rateToUsd;
  const preview = previewPoints(form.winAmount, rate);

  const set = (k: keyof SettleFormValues) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.publish('bet.settled', buildSettledPayload(form));
      onLog(`bet.settled ${short(form.betId)} · ${form.playerId} · win ${form.winAmount} ${form.currency}`);
      add(form);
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
      <form className="form" onSubmit={submit}>
        <label className="wide">
          <span>betId</span>
          <div className="row">
            <input className="mono" value={form.betId} onChange={set('betId')} required />
            <button type="button" className="ghost" title="Новый ID" onClick={() => setForm((f) => ({ ...f, betId: newBetId() }))}>
              ↻
            </button>
          </div>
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
          />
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
          <input inputMode="decimal" value={form.stake} onChange={set('stake')} required />
        </label>
        <label>
          <span>winAmount</span>
          <input inputMode="decimal" value={form.winAmount} onChange={set('winAmount')} required />
        </label>
        <div className="wide row between">
          <span className="muted small">{preview !== null ? `≈ ${preview} очк.` : ''}</span>
          <button type="submit" disabled={busy}>
            Отправить
          </button>
        </div>
      </form>

      <SentBetsList sent={sent} onResend={resend} onRollback={rollback} />
    </div>
  );
}
