import { ConfigError, loadConfig } from './config';

describe('loadConfig', () => {
  it('defaults: currencies and retry policy', () => {
    const config = loadConfig({});
    expect([...config.currencyRates.keys()]).toEqual(['USD', 'USDT', 'EUR', 'RUB', 'KZT', 'BTC']);
    expect(config.rabbitmqRetryDelayMs).toBe(5000);
    expect(config.rabbitmqMaxRetries).toBe(10);
  });

  it('accepts CURRENCY_RATES as a JSON object or a JSON string', () => {
    for (const raw of ['{"USD":1,"EUR":1.08}', '"{\\"USD\\":1,\\"EUR\\":1.08}"', `'{"USD":1,"EUR":1.08}'`]) {
      expect(loadConfig({ CURRENCY_RATES: raw }).currencyRates.get('EUR')?.toString()).toBe('1.08');
    }
  });

  it.each([
    ['{"EUR":1.08}', 'USD = 1'],
    ['{"USD":1,"EUR":"0"}', 'must be > 0'],
    // Больше 12 знаков не поместится в rate_to_usd numeric(30, 12) без округления.
    ['{"USD":1,"IDR":"0.0000615384615"}', 'at most 12 decimal places'],
  ])('rejects CURRENCY_RATES=%s', (raw, message) => {
    expect(() => loadConfig({ CURRENCY_RATES: raw })).toThrow(ConfigError);
    expect(() => loadConfig({ CURRENCY_RATES: raw })).toThrow(message);
  });
});
