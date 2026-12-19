import { RabbitMQModule } from '@golevelup/nestjs-rabbitmq';
import { Global, Module } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/config';
import { BETS_DLQ, BETS_DLX, BETS_EXCHANGE, BETS_QUEUE, BETS_RETRY_QUEUE } from './topology';

@Global()
@Module({
  imports: [
    RabbitMQModule.forRootAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        uri: config.rabbitmqUrl,
        exchanges: [
          { name: BETS_EXCHANGE, type: 'topic', options: { durable: true } },
          { name: BETS_DLX, type: 'fanout', options: { durable: true } },
        ],
        queues: [
          { name: BETS_DLQ, exchange: BETS_DLX, routingKey: '', options: { durable: true } },
          {
            name: BETS_RETRY_QUEUE,
            options: {
              durable: true,
              arguments: { 'x-dead-letter-exchange': '', 'x-dead-letter-routing-key': BETS_QUEUE },
            },
          },
        ],
        channels: { default: { prefetchCount: config.rabbitmqPrefetch, default: true } },
        connectionInitOptions: { wait: true, timeout: 30_000 },
      }),
    }),
  ],
  exports: [RabbitMQModule],
})
export class MessagingModule {}
