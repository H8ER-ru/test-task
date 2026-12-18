// Чистая логика панели событий: без React, чтобы проще тестировать.

export interface SettleFormValues {
  betId: string;
  playerId: string;
  currency: string;
  stake: string;
  winAmount: string;
}

/** Подсказка «сколько очков начислится». null, если сумма невалидна или курс неизвестен. */
export function previewPoints(winAmount: string, rateToUsd: string | undefined): number | null {
  const win = Number(winAmount);
  if (!rateToUsd || !Number.isFinite(win)) return null;
  return Math.floor(win * Number(rateToUsd)); // только подсказка; точный расчёт на сервере
}

export function short(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function buildSettledPayload(values: SettleFormValues, settledAt: Date = new Date()) {
  const { betId, playerId, currency, stake, winAmount } = values;
  return { betId, playerId, currency, stake, winAmount, settledAt: settledAt.toISOString() };
}

export function buildRollbackPayload(betId: string, rolledBackAt: Date = new Date()) {
  return { betId, rolledBackAt: rolledBackAt.toISOString() };
}

/** Текст из textarea: валидный JSON парсится, иначе уходит строкой. */
export function parseRawPayload(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text; // уйдёт строкой: consumer должен отправить её в DLQ
  }
}
