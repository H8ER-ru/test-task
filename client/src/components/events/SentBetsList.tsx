import { short } from './eventPayloads';
import type { SentBet } from './sentBets';

interface Props {
  sent: SentBet[];
  onResend: (bet: SentBet) => void;
  onRollback: (betId: string) => void;
}

export function SentBetsList({ sent, onResend, onRollback }: Props) {
  if (sent.length === 0) return null;
  return (
    <>
      <h3>Отправленные</h3>
      <ul className="sent">
        {sent.map((b) => (
          <li key={b.betId} className={b.rolledBack ? 'rolled' : undefined}>
            <span className="mono" title={b.betId}>
              {short(b.betId)}
            </span>
            <span>{b.playerId}</span>
            <span>
              {b.winAmount} {b.currency}
            </span>
            <span className="row gap-s">
              <button className="ghost small" onClick={() => onResend(b)} title="Повторить settled (идемпотентность)">
                дубль
              </button>
              <button className="ghost small danger" onClick={() => onRollback(b.betId)}>
                {b.rolledBack ? 'ещё раз' : 'откатить'}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
