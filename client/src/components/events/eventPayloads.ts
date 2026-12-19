export interface SettleFormValues {
  betId: string;
  playerId: string;
  currency: string;
  stake: string;
  winAmount: string;
}

export const MONEY_SCALE = 8;
export const ID_MAX_LENGTH = 128;
const MONEY_REGEX = new RegExp(`^\\d{1,18}(\\.\\d{1,${MONEY_SCALE}})?$`);

export type SettleFormErrors = Partial<Record<keyof SettleFormValues, string>>;

export function normalizeAmount(raw: string): string {
  return raw.trim().replace(',', '.');
}

function validateId(raw: string): string | undefined {
  const id = raw.trim();
  if (id.length === 0) return 'обязательное поле';
  if (id.length > ID_MAX_LENGTH) return `не длиннее ${ID_MAX_LENGTH} символов`;
}

function validateAmount(raw: string): string | undefined {
  const amount = normalizeAmount(raw);
  if (amount.length === 0) return 'обязательное поле';
  if (amount.startsWith('-')) return 'не может быть отрицательной';
  if (!MONEY_REGEX.test(amount)) return `число ≥ 0, меньше 1e18, до ${MONEY_SCALE} знаков после точки`;
}

export function validateSettleForm(values: SettleFormValues): SettleFormErrors {
  const errors: SettleFormErrors = {
    betId: validateId(values.betId),
    playerId: validateId(values.playerId),
    stake: validateAmount(values.stake),
    winAmount: validateAmount(values.winAmount),
  };
  return Object.fromEntries(Object.entries(errors).filter(([, e]) => e !== undefined));
}

function toScaled(decimal: string): [bigint, number] {
  const [int, frac = ''] = decimal.split('.');
  return [BigInt(int + frac), frac.length];
}

/**
 * Подсказка «сколько очков начислится»: floor(winAmount × rate), как на сервере.
 * Считаем в BigInt, а не во float: 0.35 BTC × 43000 во float даёт 15049.999…, а не 15050.
 * null, если сумма невалидна или курс неизвестен. Окно турнира не учитывается.
 */
export function previewPoints(winAmount: string, rateToUsd: string | undefined): number | null {
  const amount = normalizeAmount(winAmount);
  if (!rateToUsd || validateAmount(amount) || !/^\d+(\.\d+)?$/.test(rateToUsd)) return null;
  const [win, winScale] = toScaled(amount);
  const [rate, rateScale] = toScaled(rateToUsd);
  return Number((win * rate) / 10n ** BigInt(winScale + rateScale));
}

export function short(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

export function normalizeSettleForm(values: SettleFormValues): SettleFormValues {
  return {
    betId: values.betId.trim(),
    playerId: values.playerId.trim(),
    currency: values.currency,
    stake: normalizeAmount(values.stake),
    winAmount: normalizeAmount(values.winAmount),
  };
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
