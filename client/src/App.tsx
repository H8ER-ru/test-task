import { useCallback, useEffect, useState } from 'react';
import { api, TournamentInfo } from './api';
import { EventPanel } from './components/EventPanel';
import { Leaderboard } from './components/Leaderboard';
import { MyPosition } from './components/MyPosition';
import type { LogEntry, LogKind } from './types';
import { useLiveLeaderboard } from './useLiveLeaderboard';

const PLAYER_KEY = 'tournament.playerId';

export function App() {
  const [playerId, setPlayerId] = useState(() => localStorage.getItem(PLAYER_KEY) ?? 'player-1');
  const [info, setInfo] = useState<TournamentInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const live = useLiveLeaderboard(playerId);

  useEffect(() => localStorage.setItem(PLAYER_KEY, playerId), [playerId]);

  useEffect(() => {
    api.tournament().then(setInfo, (e: Error) => setInfoError(e.message));
  }, []);

  // Обновлять таблицу после отправки не нужно: сервер пришлёт новый рейтинг по сокету.
  const addLog = useCallback((text: string, kind: LogKind = 'ok') => {
    setLog((prev) => [{ id: Date.now() + Math.random(), at: new Date(), text, kind }, ...prev].slice(0, 30));
  }, []);

  const error = live.error ?? infoError;

  return (
    <div className="app">
      <header className="header">
        <div>
          <h1>Турнир на ставках</h1>
          <p className="muted">
            1 очко за каждый 1 USD выигрыша
            {info?.startsAt || info?.endsAt
              ? ` · окно: ${fmtDate(info.startsAt) ?? '…'} — ${fmtDate(info.endsAt) ?? '…'}`
              : ''}
          </p>
        </div>
        <label className="player-input">
          <span>X-Player-Id</span>
          <input value={playerId} onChange={(e) => setPlayerId(e.target.value)} placeholder="ID игрока" />
        </label>
      </header>

      {error && <div className="banner error">API: {error}</div>}

      <main className="layout">
        <section className="column">
          <MyPosition me={live.data?.me ?? null} playerId={playerId} />
          <Leaderboard
            entries={live.data?.top ?? null}
            size={info?.leaderboardSize ?? 100}
            playerId={playerId.trim()}
            updatedAt={live.updatedAt}
            status={live.status}
            onRefresh={live.refresh}
          />
        </section>
        <aside className="column">
          <EventPanel info={info} playerId={playerId.trim()} onLog={addLog} log={log} />
        </aside>
      </main>
    </div>
  );
}

function fmtDate(iso: string | null): string | null {
  return iso ? new Date(iso).toLocaleString() : null;
}
