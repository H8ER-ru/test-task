import { PlayerPosition } from '../api';

export function MyPosition({ me, playerId }: { me: PlayerPosition | null; playerId: string }) {
  if (!playerId.trim()) {
    return <div className="card me muted">Укажите X-Player-Id, чтобы увидеть свою позицию</div>;
  }
  return (
    <div className="card me">
      <div>
        <div className="label">Игрок</div>
        <div className="value mono">{me?.playerId ?? playerId}</div>
      </div>
      <div>
        <div className="label">Место</div>
        <div className="value big">{me?.rank != null ? `#${me.rank}` : '—'}</div>
      </div>
      <div>
        <div className="label">Очки</div>
        <div className="value big">{(me?.points ?? 0).toLocaleString()}</div>
      </div>
      {me && me.rank === null && <div className="hint">Вне рейтинга: нет выигрышей или все отменены</div>}
    </div>
  );
}
