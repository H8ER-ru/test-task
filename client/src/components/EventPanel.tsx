import type { TournamentInfo } from '../api';
import type { LogEntry, OnLog } from '../types';
import { ActivityLog } from './events/ActivityLog';
import { RawEventForm } from './events/RawEventForm';
import { SettleForm } from './events/SettleForm';
import { SimulateForm } from './events/SimulateForm';

interface Props {
  info: TournamentInfo | null;
  playerId: string;
  log: LogEntry[];
  onLog: OnLog;
}

export function EventPanel({ info, playerId, log, onLog }: Props) {
  if (info && !info.devProducerEnabled) {
    return (
      <div className="card">
        <h2>Продюсер</h2>
        <p className="muted">
          Dev-продюсер выключен (DEV_PRODUCER_ENABLED=false). Используйте CLI: <code>npm run produce</code>
        </p>
      </div>
    );
  }
  return (
    <>
      <SettleForm info={info} playerId={playerId} onLog={onLog} />
      <SimulateForm onLog={onLog} />
      <RawEventForm onLog={onLog} />
      <ActivityLog log={log} />
    </>
  );
}
