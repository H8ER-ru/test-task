import Decimal from 'decimal.js';

export class UnprocessableEventError extends Error {}

export class UnknownCurrencyError extends UnprocessableEventError {
  constructor(readonly currency: string) {
    super(`Unknown currency "${currency}": no rate in config`);
  }
}

export class PointsOverflowError extends UnprocessableEventError {}

const ExactDecimal = Decimal.clone({ precision: 64 });

export interface PointsCalculation {
  rateToUsd: Decimal;
  winAmountUsd: Decimal;
  points: number;
}

/**
 * 1 очко за каждый полный 1 USD выигрыша: floor(winAmount * rate).
 * Округление на уровне ставки, а не суммы: очки ставки фиксируются при settle,
 * и rollback вычитает ровно их же (см. DECISIONS.md).
 */
export function calculatePoints(
  winAmount: Decimal,
  currency: string,
  rates: ReadonlyMap<string, Decimal>,
): PointsCalculation {
  const rateToUsd = rates.get(currency);
  if (!rateToUsd) throw new UnknownCurrencyError(currency);
  const winAmountUsd = new ExactDecimal(winAmount).mul(rateToUsd);
  const points = winAmountUsd.floor();
  if (points.gt(Number.MAX_SAFE_INTEGER)) {
    throw new PointsOverflowError(`Points overflow for win ${winAmount.toString()} ${currency}`);
  }
  return { rateToUsd, winAmountUsd, points: points.toNumber() };
}
