export const BETS_EXCHANGE = 'bets';
export const BETS_QUEUE = 'tournament.bets';

/** Сообщения, которые не удалось обработать (невалидная схема, неизвестная валюта, исчерпаны повторы). */
export const BETS_DLX = 'bets.dlx';
export const BETS_DLQ = 'tournament.bets.dlq';

/**
 * Отложенные повторы после временной ошибки. Consumer публикует сюда копию сообщения
 * с per-message TTL (expiration); по истечении RabbitMQ dead-letter'ит её через default exchange
 * обратно в BETS_QUEUE. Консьюмеров у очереди нет. Задержка у всех сообщений одинаковая,
 * поэтому порядок истечения совпадает с FIFO
 */
export const BETS_RETRY_QUEUE = 'tournament.bets.retry';

export const RETRY_ATTEMPT_HEADER = 'x-retry-attempt';
export const ORIGINAL_ROUTING_KEY_HEADER = 'x-original-routing-key';
