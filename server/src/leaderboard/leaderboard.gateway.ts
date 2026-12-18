import { Inject, Logger, OnModuleDestroy } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import { APP_CONFIG } from '../config/config';
import type { AppConfig } from '../config/config';
import { normalizePlayerId } from './leaderboard.controller';
import { Leaderboard, LeaderboardService } from './leaderboard.service';
import { ScoreChanges } from './score-changes';

/** Путь socket.io: под /api, чтобы его проксировали те же правила nginx и Vite, что и HTTP API. */
export const LEADERBOARD_WS_PATH = '/api/socket.io';
export const LEADERBOARD_WS_NAMESPACE = '/leaderboard';

export type SubscribeAck = { ok: true; leaderboard: Leaderboard } | { ok: false; error: string };

interface SocketData {
  subscribed?: boolean;
  playerId?: string;
}

/**
 * Лидерборд по WebSocket (socket.io), в дополнение к GET /api/leaderboard.
 *
 * Протокол:
 * - клиент → `subscribe` `{ playerId? }`, в ack получает текущий снимок `{ top, me }`.
 *   Повторный `subscribe` меняет игрока (аналог заголовка X-Player-Id);
 * - сервер → `leaderboard` `{ top, me }` после изменения очков, не чаще LEADERBOARD_PUSH_INTERVAL_MS.
 *
 * Рассылка: изменения копятся и уходят одной пачкой (trailing throttle), топ читается один раз,
 * позиция — один раз на каждого уникального игрока среди подписчиков.
 */
@WebSocketGateway({ path: LEADERBOARD_WS_PATH, namespace: LEADERBOARD_WS_NAMESPACE })
export class LeaderboardGateway implements OnGatewayInit, OnModuleDestroy {
  private readonly logger = new Logger(LeaderboardGateway.name);
  private timer?: NodeJS.Timeout;
  private unsubscribe?: () => void;

  @WebSocketServer()
  private readonly namespace: Namespace;

  constructor(
    private readonly leaderboard: LeaderboardService,
    private readonly scoreChanges: ScoreChanges,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  afterInit(): void {
    this.unsubscribe = this.scoreChanges.subscribe(() => this.scheduleBroadcast());
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    clearTimeout(this.timer);
  }

  @SubscribeMessage('subscribe')
  async subscribe(@ConnectedSocket() client: Socket, @MessageBody() body: unknown): Promise<SubscribeAck> {
    let playerId: string | undefined;
    try {
      const raw = (body as { playerId?: unknown } | null)?.playerId;
      playerId = normalizePlayerId(typeof raw === 'string' && raw.trim() === '' ? undefined : (raw as string | undefined));
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
    const data = client.data as SocketData;
    data.subscribed = true;
    data.playerId = playerId;
    return { ok: true, leaderboard: await this.leaderboard.get(playerId) };
  }

  private scheduleBroadcast(): void {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.broadcast().catch((err) => this.logger.error(`broadcast failed: ${(err as Error).message}`));
    }, this.config.leaderboardPushIntervalMs);
  }

  /** Публичный для тестов. */
  async broadcast(): Promise<void> {
    const byPlayer = new Map<string | undefined, Socket[]>();
    for (const socket of this.namespace.sockets.values()) {
      const data = socket.data as SocketData;
      if (!data.subscribed) continue;
      const group = byPlayer.get(data.playerId) ?? [];
      group.push(socket);
      byPlayer.set(data.playerId, group);
    }
    if (byPlayer.size === 0) return;

    // Очки точно изменились: не ждём истечения TTL кэша, иначе разослали бы устаревший топ.
    this.leaderboard.invalidateTop();
    for (const [playerId, sockets] of byPlayer) {
      const snapshot = await this.leaderboard.get(playerId);
      for (const socket of sockets) socket.emit('leaderboard', snapshot);
    }
  }
}
