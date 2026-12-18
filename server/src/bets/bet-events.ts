import Decimal from 'decimal.js';
import { z } from 'zod';
import { CURRENCY_CODE_REGEX } from '../config/config';

export const BET_SETTLED = 'bet.settled';
export const BET_ROLLBACK = 'bet.rollback';
export type BetEventType = typeof BET_SETTLED | typeof BET_ROLLBACK;

export const MONEY_SCALE = 8;
const MONEY_MAX = new Decimal('1e18');

const idSchema = z.union([z.string().trim().min(1).max(128), z.number().int().nonnegative()]).transform(String);

const moneySchema = z
  .union([z.number(), z.string().trim().regex(/^-?\d+(\.\d+)?$/, 'must be a decimal number')])
  .transform((v) => new Decimal(v))
  .refine((d) => d.gte(0), 'must be >= 0')
  .refine((d) => d.lt(MONEY_MAX), 'is too large')
  .refine((d) => d.decimalPlaces() <= MONEY_SCALE, `must have at most ${MONEY_SCALE} decimal places`);

const timestampSchema = z.iso.datetime({ offset: true }).transform((s) => new Date(s));

export const betSettledSchema = z.object({
  betId: idSchema,
  playerId: idSchema,
  currency: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .pipe(z.string().regex(CURRENCY_CODE_REGEX, 'invalid currency code')),
  stake: moneySchema,
  winAmount: moneySchema,
  settledAt: timestampSchema,
});

export const betRollbackSchema = z.object({
  betId: idSchema,
  rolledBackAt: timestampSchema.optional(),
});

export type BetSettledEvent = z.output<typeof betSettledSchema>;
export type BetRollbackEvent = z.output<typeof betRollbackSchema>;

export type ParseResult<T> = { ok: true; event: T } | { ok: false; error: string };

function toResult<T>(r: z.ZodSafeParseResult<T>): ParseResult<T> {
  return r.success ? { ok: true, event: r.data } : { ok: false, error: z.prettifyError(r.error) };
}

export const parseBetSettled = (payload: unknown) => toResult(betSettledSchema.safeParse(payload));
export const parseBetRollback = (payload: unknown) => toResult(betRollbackSchema.safeParse(payload));
