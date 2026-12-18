import { LeaderboardEntry } from '../api';
import type { LiveStatus } from '../useLiveLeaderboard';

interface Props {
  entries: LeaderboardEntry[] | null;
  size: number;
  playerId: string;
  updatedAt: Date | null;
  status: LiveStatus;
  onRefresh: () => void;
}

export function Leaderboard({ entries, size, playerId, updatedAt, status, onRefresh }: Props) {
  return (
    <div className="card">
      <div className="card-head">
        <h2>Топ-{size}</h2>
        <div className="row gap">
          <span className="muted small">{updatedAt ? `обновлено ${updatedAt.toLocaleTimeString()}` : 'загрузка…'}</span>
          <span className={`status ${status}`} title={STATUS_HINT[status]}>
            {STATUS_LABEL[status]}
          </span>
          <button className="ghost" onClick={onRefresh}>
            Обновить
          </button>
        </div>
      </div>

      {entries && entries.length === 0 ? (
        <p className="muted empty">Пока пусто. Отправьте ставку или запустите симуляцию →</p>
      ) : (
        <table className="table">
          <thead>
            <tr>
              <th className="num">#</th>
              <th>Игрок</th>
              <th className="num">Очки</th>
            </tr>
          </thead>
          <tbody>
            {(entries ?? []).map((e) => (
              <tr key={e.playerId} className={e.playerId === playerId ? 'mine' : undefined}>
                <td className="num rank">{medal(e.rank)}</td>
                <td className="mono">{e.playerId}</td>
                <td className="num">{e.points.toLocaleString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const STATUS_LABEL: Record<LiveStatus, string> = { live: '● live', connecting: '○ подключение', offline: '○ нет соединения' };
const STATUS_HINT: Record<LiveStatus, string> = {
  live: 'Обновления приходят по WebSocket',
  connecting: 'Подключаемся к WebSocket',
  offline: 'WebSocket недоступен, переподключаемся. Данные могут быть устаревшими',
};

// да, иишка предложила использовать эмоджи для медалей, я не против :)
function medal(rank: number) {
  return ['🥇', '🥈', '🥉'][rank - 1] ?? rank;
}
