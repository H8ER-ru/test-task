import Decimal from 'decimal.js';
import { z } from 'zod';

export const DEFAULT_CURRENCY_RATES: Record<string, string> = {
  USD: '1',
  USDT: '1',
  EUR: '1.08',
  RUB: '0.011',
  KZT: '0.0019',
  BTC: '43000',
};

export const CURRENCY_CODE_REGEX = /^[A-Z0-9]{2,10}$/;
const DECIMAL_REGEX = /^\d+(\.\d+)?$/;
export const RATE_SCALE = 12;
const RATE_MAX = new Decimal('1e18');

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);

const optionalIsoDate = z.preprocess(
  emptyToUndefined,
  z.iso
    .datetime({ offset: true })
    .transform((s) => new Date(s))
    .optional(),
);

const ratesSchema = z
  .record(
    z.string().regex(CURRENCY_CODE_REGEX, 'currency code must be 2-10 uppercase letters/digits'),
    z.union([z.number().positive(), z.string().regex(DECIMAL_REGEX)]),
  )
  .transform((raw, ctx) => {
    const rates = new Map<string, Decimal>();
    for (const [code, value] of Object.entries(raw)) {
      const rate = new Decimal(value);
      if (rate.lte(0)) {
        ctx.addIssue({ code: 'custom', message: `rate for ${code} must be > 0` });
        return z.NEVER;
      }
      if (rate.decimalPlaces() > RATE_SCALE || rate.gte(RATE_MAX)) {
        ctx.addIssue({
          code: 'custom',
          message: `rate for ${code} must be < ${RATE_MAX.toFixed()} with at most ${RATE_SCALE} decimal places`,
        });
        return z.NEVER;
      }
      rates.set(code, rate);
    }
    if (!rates.get('USD')?.eq(1)) {
      ctx.addIssue({ code: 'custom', message: 'rates must contain USD = 1 (points are counted in USD)' });
      return z.NEVER;
    }
    return rates as ReadonlyMap<string, Decimal>;
  });

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().default('postgres://tournament:tournament@localhost:5432/tournament'),
    RABBITMQ_URL: z.string().default('amqp://guest:guest@localhost:5672'),
    RABBITMQ_PREFETCH: z.preprocess(emptyToUndefined, z.coerce.number().int().min(1).max(1000).default(20)),
    RABBITMQ_RETRY_DELAY_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(100).max(3_600_000).default(5000),
    ),
    RABBITMQ_MAX_RETRIES: z.preprocess(emptyToUndefined, z.coerce.number().int().min(0).max(1000).default(10)),
    LEADERBOARD_CACHE_TTL_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(0).max(60_000).default(1000),
    ),
    LEADERBOARD_PUSH_INTERVAL_MS: z.preprocess(
      emptyToUndefined,
      z.coerce.number().int().min(50).max(60_000).default(500),
    ),
    CURRENCY_RATES: z.preprocess(emptyToUndefined, z.string().optional()),
    TOURNAMENT_STARTS_AT: optionalIsoDate,
    TOURNAMENT_ENDS_AT: optionalIsoDate,
    DEV_PRODUCER_ENABLED: z.preprocess(
      emptyToUndefined,
      z
        .enum(['true', 'false'])
        .default('false')
        .transform((v) => v === 'true'),
    ),
  })
  .refine((e) => !e.TOURNAMENT_STARTS_AT || !e.TOURNAMENT_ENDS_AT || e.TOURNAMENT_STARTS_AT < e.TOURNAMENT_ENDS_AT, {
    message: 'TOURNAMENT_STARTS_AT must be before TOURNAMENT_ENDS_AT',
  });

export interface AppConfig {
  port: number;
  databaseUrl: string;
  rabbitmqUrl: string;
  rabbitmqPrefetch: number;
  rabbitmqRetryDelayMs: number;
  rabbitmqMaxRetries: number;
  currencyRates: ReadonlyMap<string, Decimal>;
  leaderboardCacheTtlMs: number;
  /** Как часто (не чаще) рассылать обновления лидерборда по WebSocket. */
  leaderboardPushIntervalMs: number;
  tournament: { startsAt?: Date; endsAt?: Date };
  devProducerEnabled: boolean;
}

export const APP_CONFIG = Symbol('APP_CONFIG');

export class ConfigError extends Error {}

const RATES_FORMAT_HINT = `CURRENCY_RATES must be a JSON object, e.g. {"USD":1,"EUR":1.08}`;

export function parseRatesJson(raw: string): unknown {
  const candidates = [raw.trim()];
  const unquoted = stripOuterQuotes(candidates[0]);
  if (unquoted !== candidates[0]) candidates.push(unquoted);

  for (const candidate of candidates) {
    let value: unknown;
    try {
      value = JSON.parse(candidate);
    } catch {
      continue;
    }
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        throw new ConfigError(`${RATES_FORMAT_HINT}; got a JSON string that does not contain JSON`);
      }
    }
    return value;
  }
  throw new ConfigError(RATES_FORMAT_HINT);
}

function stripOuterQuotes(s: string): string {
  const first = s[0];
  if (s.length >= 2 && (first === "'" || first === '"') && s.at(-1) === first) return s.slice(1, -1).trim();
  return s;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  const e = parsed.data;

  const ratesInput = e.CURRENCY_RATES ? parseRatesJson(e.CURRENCY_RATES) : DEFAULT_CURRENCY_RATES;
  const rates = ratesSchema.safeParse(ratesInput);
  if (!rates.success) {
    throw new ConfigError(`Invalid CURRENCY_RATES:\n${z.prettifyError(rates.error)}`);
  }

  return {
    port: e.PORT,
    databaseUrl: e.DATABASE_URL,
    rabbitmqUrl: e.RABBITMQ_URL,
    rabbitmqPrefetch: e.RABBITMQ_PREFETCH,
    rabbitmqRetryDelayMs: e.RABBITMQ_RETRY_DELAY_MS,
    rabbitmqMaxRetries: e.RABBITMQ_MAX_RETRIES,
    currencyRates: rates.data,
    leaderboardCacheTtlMs: e.LEADERBOARD_CACHE_TTL_MS,
    leaderboardPushIntervalMs: e.LEADERBOARD_PUSH_INTERVAL_MS,
    tournament: { startsAt: e.TOURNAMENT_STARTS_AT, endsAt: e.TOURNAMENT_ENDS_AT },
    devProducerEnabled: e.DEV_PRODUCER_ENABLED,
  };
}
