import { useReducer } from 'react';
import type { SettleFormValues } from './eventPayloads';

export interface SentBet extends SettleFormValues {
  rolledBack: boolean;
}

export const SENT_BETS_LIMIT = 10;

export type SentBetsAction = { type: 'added'; bet: SettleFormValues } | { type: 'rolledBack'; betId: string };

export function sentBetsReducer(state: SentBet[], action: SentBetsAction): SentBet[] {
  switch (action.type) {
    case 'added':
      return [{ ...action.bet, rolledBack: false }, ...state].slice(0, SENT_BETS_LIMIT);
    case 'rolledBack':
      return state.map((b) => (b.betId === action.betId ? { ...b, rolledBack: true } : b));
  }
}

export function useSentBets() {
  const [sent, dispatch] = useReducer(sentBetsReducer, []);
  return {
    sent,
    add: (bet: SettleFormValues) => dispatch({ type: 'added', bet }),
    markRolledBack: (betId: string) => dispatch({ type: 'rolledBack', betId }),
  };
}
