import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { loadConfig } from './config/config';

async function bootstrap() {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(config));
  app.setGlobalPrefix('api');
  // Graceful shutdown: на SIGTERM перестаём брать сообщения и закрываем соединения.
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');

  const logger = new Logger('Bootstrap');
  logger.log(`HTTP on :${config.port}, currencies: ${[...config.currencyRates.keys()].join(', ')}`);
  if (config.devProducerEnabled) logger.warn('DEV_PRODUCER_ENABLED=true: POST /api/dev/* is exposed');
}

void bootstrap();
