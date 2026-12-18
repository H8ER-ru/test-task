import { FormEvent, useState } from 'react';
import { api, SimulateRequest } from '../../api';
import type { OnLog } from '../../types';

export function SimulateForm({ onLog }: { onLog: OnLog }) {
  const [opts, setOpts] = useState<SimulateRequest>({ count: 200, players: 30, rollbackRate: 0.1, duplicateRate: 0.05 });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof SimulateRequest) => (e: { target: { value: string } }) => setOpts((o) => ({ ...o, [k]: Number(e.target.value) }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.simulate(opts);
      onLog(`симуляция: ${r.published} событий (settled ${r.settled}, rollback ${r.rollback})`);
    } catch (err) {
      onLog(`симуляция: ${(err as Error).message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card">
      <h2>Симуляция</h2>
      <p className="muted small">Случайные ставки в разных валютах, часть откатывается (иногда раньше settled), часть дублируется.</p>
      <form className="form" onSubmit={submit}>
        <label>
          <span>Ставок</span>
          <input type="number" min={1} max={10000} value={opts.count} onChange={set('count')} />
        </label>
        <label>
          <span>Игроков</span>
          <input type="number" min={1} value={opts.players} onChange={set('players')} />
        </label>
        <label>
          <span>Доля откатов</span>
          <input type="number" min={0} max={1} step={0.05} value={opts.rollbackRate} onChange={set('rollbackRate')} />
        </label>
        <label>
          <span>Доля дублей</span>
          <input type="number" min={0} max={1} step={0.05} value={opts.duplicateRate} onChange={set('duplicateRate')} />
        </label>
        <div className="wide row end">
          <button type="submit" disabled={busy}>
            Сгенерировать
          </button>
        </div>
      </form>
    </div>
  );
}
