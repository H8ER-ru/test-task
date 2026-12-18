export const BETS_EXCHANGE = 'bets';
export const BETS_QUEUE = 'tournament.bets';

/** Сообщения, которые не удалось обработать (невалидная схема, неизвестная валюта, повторная ошибка БД). */
export const BETS_DLX = 'bets.dlx';
export const BETS_DLQ = 'tournament.bets.dlq';
