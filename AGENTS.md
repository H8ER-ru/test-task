# AGENTS.md

Инструкции для AI-агентов (и людей), которые работают с этим репозиторием.

## Что это
Турнир на ставках: NestJS-сервис потребляет `bet.settled` / `bet.rollback` из RabbitMQ, начисляет очки в PostgreSQL и отдаёт лидерборд. В `client/` лежит React-UI для ручной проверки. Обоснования решений — в `DECISIONS.md`: прочитайте его, прежде чем менять бизнес-логику.

## Команды

Сервер (`cd server`):

| Команда | Что делает |
|---|---|
| `npm install` | зависимости |
| `npm run typecheck` | проверка типов, включая тесты |
| `npm run lint` | ESLint с правилами на типах (typescript-eslint `recommendedTypeChecked`) |
| `npm test` | unit- и интеграционные тесты (PGlite, Docker не нужен). Запускайте после любых изменений |
| `npm run build` | сборка в `dist/` |
| `npm run start:dev` | dev-сервер; нужны postgres и rabbitmq: `docker compose up -d postgres rabbitmq` |
| `npm run test:e2e` | e2e, нужен поднятый `docker compose up -d --build` |
| `npm run produce -- --help` | CLI-продюсер (после `build`) |

Клиент (`cd client`): `npm run dev` (порт 5173, проксирует `/api` → `:3000`), `npm run lint` (ESLint + react-hooks), `npm run build` (включает `tsc`), `npm test` (Vitest + Testing Library в jsdom, `api` замокан, сервер не нужен).

CI (`.github/workflows/ci.yml`) на каждый push в `main` и PR гоняет для сервера `lint`, `typecheck`, `test`, `build`, для клиента `lint`, `test`, `build`. E2E в CI нет: им нужен docker compose. Перед пушем прогоните те же команды локально.

Весь стек: `docker compose up --build` из корня.

## Карта кода
- `server/src/bets/bet-events.ts`: zod-схемы событий, routing keys.
- `server/src/bets/points.ts`: расчёт очков (`floor(winAmount × rate)`).
- `server/src/bets/bets.service.ts`: вся логика идемпотентности и rollback (raw SQL, одна транзакция на событие).
- `server/src/bets/bets.consumer.ts`: подписка RabbitMQ и политика ack / отложенный повтор / DLQ. Решение принимает `process()` (тестируется без брокера), публикацию в retry-очередь делает `handle()`.
- `server/src/leaderboard/`: топ-100 (кэш в памяти, `ttl-cache.ts`) и позиция игрока; `leaderboard.gateway.ts` — тот же лидерборд по WebSocket, `score-changes.ts` — сигнал «очки изменились» от `BetsService` после коммита. В тестах, которые читают рейтинг сразу после записи, ставьте `leaderboardCacheTtlMs: 0`.
- `server/src/database/db.ts`: абстракция `Db`. Сервисы зависят от неё, а не от TypeORM.
- `server/src/database/migrations/`: схема. Миграции перечислены явно в `data-source-options.ts`.
- `server/src/messaging/topology.ts`: имена exchange и очередей (основная, retry, DLQ) и заголовков повтора.
- `server/src/producer/`: генератор событий, CLI, dev-эндпоинты.
- `server/test/pglite-db.ts`: in-process Postgres для тестов.

## Правила
- **Деньги** — только `decimal.js` и `numeric` в БД. Никаких `Number` для сумм (кроме UI-подсказки на клиенте).
- **Изменение счёта** — только атомарно (`points = points ± x`) и в одной транзакции с записью в `bets`. Порядок блокировок: `bets`, затем `player_scores`.
- **Идемпотентность** держится на `bet_id` и `ON CONFLICT`. Нельзя заменить на «SELECT, потом INSERT»: появится гонка состояний.
- **Новая колонка или индекс** — новая миграция в `src/database/migrations/` и добавление её в `MIGRATIONS`. Старые миграции не редактировать.
- **Изменение правил начисления** — обновить `DECISIONS.md` и модель в тесте симуляции (`test/tournament.spec.ts`).
- В новых классах с `@Inject(TOKEN)` типы-интерфейсы импортируйте через `import type` (включены `isolatedModules` и `emitDecoratorMetadata`).
- Nest 12 поставляется как ESM, а проект собирается в CommonJS. Jest запускается с `--experimental-vm-modules` (уже прописано в `npm test`).
- Тесты пишите на PGlite (`PgliteDb.create()`), а не на моках репозиториев: SQL — главный источник риска.
- Комментарии и документация на русском, идентификаторы на английском.
