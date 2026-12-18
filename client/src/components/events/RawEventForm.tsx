import { FormEvent, useState } from 'react';
import { api, RoutingKey } from '../../api';
import type { OnLog } from '../../types';
import { parseRawPayload } from './eventPayloads';

const RAW_EXAMPLE = JSON.stringify(
  { betId: 'raw-1', playerId: 'player-1', currency: 'XYZ', stake: '1', winAmount: '10', settledAt: new Date().toISOString() },
  null,
  2,
);

export function RawEventForm({ onLog }: { onLog: OnLog }) {
  const [open, setOpen] = useState(false);
  const [routingKey, setRoutingKey] = useState<RoutingKey>('bet.settled');
  const [text, setText] = useState(RAW_EXAMPLE);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api.publish(routingKey, parseRawPayload(text));
      onLog(`${routingKey}: произвольный payload отправлен`);
    } catch (err) {
      onLog(`${routingKey}: ${(err as Error).message}`, 'error');
    }
  }

  return (
    <div className="card">
      <button className="link" onClick={() => setOpen((o) => !o)}>
        {open ? '▾' : '▸'} Произвольное событие (проверка DLQ)
      </button>
      {open && (
        <form className="form" onSubmit={submit}>
          <label className="wide">
            <span>Routing key</span>
            <select value={routingKey} onChange={(e) => setRoutingKey(e.target.value as RoutingKey)}>
              <option value="bet.settled">bet.settled</option>
              <option value="bet.rollback">bet.rollback</option>
            </select>
          </label>
          <label className="wide">
            <span>Payload (публикуется как есть, без валидации)</span>
            <textarea className="mono" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="wide row between">
            <span className="muted small">Невалидные события видны в RabbitMQ UI: очередь tournament.bets.dlq</span>
            <button type="submit">Отправить</button>
          </div>
        </form>
      )}
    </div>
  );
}
