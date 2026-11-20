/**
 * Express app. Kept separate from server.ts so tests can build it with a fake
 * TVDB client.
 */
import express, { Application } from 'express';
import { createRoutes } from './routes';
import { ProviderService } from './service';
import { BASE_PATH } from './provider';
import { logger } from './util/logger';

export function createApp(service: ProviderService): Application {
  const app = express();

  app.use((req, _res, next) => {
    logger.info(`${req.method} ${req.originalUrl}`);
    next();
  });
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));

  app.use(BASE_PATH, createRoutes(service));
  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  return app;
}
