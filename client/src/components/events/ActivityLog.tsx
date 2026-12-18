import type { LogEntry } from '../../types';

export function ActivityLog({ log }: { log: LogEntry[] }) {
  return (
    <div className="card">
      <h2>Журнал</h2>
      {log.length === 0 ? (
        <p className="muted small">Здесь появятся отправленные события</p>
      ) : (
        <ul className="log">
          {log.map((l) => (
            <li key={l.id} className={l.kind}>
              <span className="muted">{l.at.toLocaleTimeString()}</span> {l.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
