export interface LeaderboardEntry {
  rank: number;
  playerId: string;
  points: number;
}

export interface PlayerPosition {
  playerId: string;
  points: number;
  rank: number | null;
}

export interface Leaderboard {
  top: LeaderboardEntry[];
  me: PlayerPosition | null;
}

export interface TournamentInfo {
  currencies: { code: string; rateToUsd: string }[];
  startsAt: string | null;
  endsAt: string | null;
  leaderboardSize: number;
  devProducerEnabled: boolean;
}

export type RoutingKey = 'bet.settled' | 'bet.rollback';

export interface SimulateRequest {
  count: number;
  players: number;
  rollbackRate: number;
  duplicateRate: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const message = (body as { message?: string } | null)?.message ?? res.statusText;
    throw new Error(`${res.status}: ${message}`);
  }
  return body as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  leaderboard: (playerId: string, signal?: AbortSignal) =>
    request<Leaderboard>('/leaderboard', {
      headers: playerId.trim() ? { 'X-Player-Id': playerId.trim() } : {},
      signal,
    }),
  tournament: () => request<TournamentInfo>('/tournament'),
  publish: (routingKey: RoutingKey, payload: unknown) =>
    request<{ published: number }>('/dev/events', json({ routingKey, payload })),
  simulate: (opts: SimulateRequest) =>
    request<{ published: number; settled: number; rollback: number }>('/dev/simulate', json(opts)),
};

export function newBetId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `bet-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
