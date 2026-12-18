import { Injectable } from '@nestjs/common';

/**
 * Сигнал «очки изменились» внутри процесса: BetsService вызывает notify() после коммита,
 * LeaderboardGateway подписывается и рассылает обновления по WebSocket.
 * Сигнал без данных: подписчик сам перечитывает рейтинг, поэтому потерять «дельту» нельзя.
 */
@Injectable()
export class ScoreChanges {
  private readonly listeners = new Set<() => void>();

  notify(): void {
    for (const listener of this.listeners) listener();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
