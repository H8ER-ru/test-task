# Турнир на ставках

Сервис начисляет очки игрокам по событиям из RabbitMQ и отдаёт лидерборд.

- **`bet.settled`**: 1 очко за каждый полный 1 USD выигрыша. Валюты переводятся в USD по курсу из конфига.
- **`bet.rollback`**: отменяет ставку и списывает её очки.
- **`GET /api/leaderboard`**: топ-100 и позиция игрока из заголовка `X-Player-Id`.
- **WebSocket** (socket.io, namespace `/leaderboard`, path `/api/socket.io`): клиент шлёт `subscribe` `{ playerId? }` и в ack получает снимок `{ top, me }`, дальше сервер сам присылает событие `leaderboard` после изменения очков. UI работает через него.

Стек: NestJS 12, PostgreSQL 17, RabbitMQ 4, TypeORM (подключение и миграции), React + Vite для UI.
Принятые решения в [DECISIONS.md](DECISIONS.md).

## Быстрый старт

```bash
docker compose up --build
```

| Что | Адрес |
|---|---|
| UI (лидерборд и генератор событий) | http://localhost:8080 |
| API | http://localhost:3000/api |
| RabbitMQ UI (guest / guest) | http://localhost:15672 |
| PostgreSQL | `postgres://tournament:tournament@localhost:5432/tournament` |

Параметры переопределяются через `.env` [.env.example](.env.example).

## Как проверить

**Через UI.** Откройте http://localhost:8080 и введите свой `X-Player-Id` справа сверху. Дальше можно:

- отправить ставку формой, затем нажать «дубль» (очки не изменятся) или «откатить» (очки спишутся);
- запустить «Симуляцию»: случайные ставки в разных валютах, откаты (в том числе раньше settled) и дубли;
- открыть «Произвольное событие» и отправить битый JSON: он окажется в очереди `tournament.bets.dlq` в RabbitMQ UI.

**Через CLI-продюсер** (пишет напрямую в RabbitMQ):

```bash
docker compose exec server node dist/producer/cli.js --count 1000 --players 50
docker compose exec server node dist/producer/cli.js --settled '{"betId":"b1","playerId":"alice","currency":"EUR","stake":"10","winAmount":"100","settledAt":"2026-12-17T10:00:00Z"}'
docker compose exec server node dist/producer/cli.js --rollback b1
docker compose exec server node dist/producer/cli.js --help
```

**Через curl:**

```bash
curl -s localhost:3000/api/leaderboard -H 'X-Player-Id: alice' | jq
```

## Конфигурация (env сервера)

| Переменная | По умолчанию | |
|---|---|---|
| `PORT` | `3000` | |
| `DATABASE_URL` | `postgres://tournament:tournament@localhost:5432/tournament` | |
| `RABBITMQ_URL` | `amqp://guest:guest@localhost:5672` | |
| `RABBITMQ_PREFETCH` | `20` | сколько сообщений обрабатывается параллельно |
| `RABBITMQ_RETRY_DELAY_MS` | `5000` | через сколько повторить сообщение после временной ошибки (например, БД недоступна) |
| `RABBITMQ_MAX_RETRIES` | `10` | сколько повторов до DLQ |
| `LEADERBOARD_CACHE_TTL_MS` | `1000` | сколько кэшировать топ-100 в памяти процесса; `0` выключает кэш |
| `LEADERBOARD_PUSH_INTERVAL_MS` | `500` | как часто (не чаще) рассылать обновления по WebSocket |
| `CURRENCY_RATES` | USD 1, USDT 1, EUR 1.08, RUB 0.011, KZT 0.0019, BTC 43000 | JSON-объект вида `{"USD":1,"EUR":1.08}`: сколько USD стоит 1 единица валюты, до 12 знаков после точки. `USD=1` обязателен. Также принимается JSON-строка с объектом внутри (`"{\"USD\":1}"`) и объект в лишних внешних кавычках. В `.env` пишите `CURRENCY_RATES='{"USD":1,"EUR":1.08}'` |
| `TOURNAMENT_STARTS_AT` / `TOURNAMENT_ENDS_AT` | не заданы | ISO-8601. Ставки с `settledAt` вне окна дают 0 очков |
| `DEV_PRODUCER_ENABLED` | `false` (в compose `true`) | включает `/api/dev/*` |

Конфиг валидируется при старте: если он неверный, процесс сразу падает с понятной ошибкой.

`GET /api/health` проверяет Postgres и соединение с RabbitMQ: `200 {"status":"ok","checks":{...}}` или `503` с разбивкой по зависимостям. Его использует healthcheck в docker-compose.

## Тесты

```bash
cd server && npm test
```

E2E-тест проходит весь путь RabbitMQ → consumer → Postgres → HTTP на поднятом стеке:

```bash
docker compose up -d --build
```

```bash
cd server && npm run test:e2e
```
