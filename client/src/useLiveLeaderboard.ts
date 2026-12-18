import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { api, Leaderboard } from './api';

const WS_NAMESPACE = '/leaderboard';
const WS_PATH = '/api/socket.io';
const RESUBSCRIBE_DEBOUNCE_MS = 300;

type SubscribeAck = { ok: true; leaderboard: Leaderboard } | { ok: false; error: string };

export type LiveStatus = 'connecting' | 'live' | 'offline';

/**
 * Лидерборд в реальном времени: подписка по WebSocket (socket.io), сервер сам присылает
 * обновления после изменения очков. При обрыве socket.io сам переподключается и подписка
 * восстанавливается; refresh() — разовый HTTP-запрос для кнопки «Обновить».
 */
export function useLiveLeaderboard(playerId: string) {
  const [data, setData] = useState<Leaderboard | null>(null);
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const playerRef = useRef(playerId.trim());
  // Номер последней подписки: ответ на устаревшую (игрок уже сменился) игнорируем.
  const seqRef = useRef(0);

  const apply = useCallback((lb: Leaderboard) => {
    setData(lb);
    setUpdatedAt(new Date());
    setError(null);
  }, []);

  const subscribe = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket?.connected) return;
    const seq = ++seqRef.current;
    try {
      const ack: SubscribeAck = await socket.timeout(5000).emitWithAck('subscribe', { playerId: playerRef.current || undefined });
      if (seq !== seqRef.current) return;
      if (ack.ok) apply(ack.leaderboard);
      else setError(ack.error);
    } catch (e) {
      if (seq === seqRef.current) setError((e as Error).message);
    }
  }, [apply]);

  const refresh = useCallback(
    async (signal?: AbortSignal) => {
      try {
        apply(await api.leaderboard(playerRef.current, signal));
      } catch (e) {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      }
    },
    [apply],
  );

  // Одно соединение на всё время жизни страницы; socket.io сам переподключается.
  useEffect(() => {
    const socket = io(WS_NAMESPACE, { path: WS_PATH });
    socketRef.current = socket;
    socket.on('connect', () => {
      setStatus('live');
      void subscribe(); // после переподключения сервер не помнит подписку
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', () => setStatus('offline'));
    socket.on('leaderboard', apply);
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [apply, subscribe]);

  // Смена игрока = повторная подписка (с задержкой, чтобы не слать запрос на каждую букву).
  useEffect(() => {
    playerRef.current = playerId.trim();
    // Если сокет не подключён, подписка с новым игроком уйдёт в обработчике connect.
    const timer = setTimeout(() => void subscribe(), RESUBSCRIBE_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [playerId, subscribe]);

  return { data, updatedAt, status, error, refresh: () => void refresh() };
}
