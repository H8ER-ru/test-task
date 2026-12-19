import type { TournamentInfo } from '../api';

/** Те же валюты и курсы, что по умолчанию на сервере (server/src/config/config.ts) и в .env.example. */
export const CURRENCIES: TournamentInfo['currencies'] = [
  { code: 'USD', rateToUsd: '1' },
  { code: 'USDT', rateToUsd: '1' },
  { code: 'EUR', rateToUsd: '1.08' },
  { code: 'RUB', rateToUsd: '0.011' },
  { code: 'KZT', rateToUsd: '0.0019' },
  { code: 'BTC', rateToUsd: '43000' },
];

export const tournamentInfo = (overrides: Partial<TournamentInfo> = {}): TournamentInfo => ({
  currencies: CURRENCIES,
  startsAt: null,
  endsAt: null,
  leaderboardSize: 100,
  devProducerEnabled: true,
  ...overrides,
});
