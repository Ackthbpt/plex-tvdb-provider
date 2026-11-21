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

  // One line per request, written when the response finishes, so the status
  // code (200 / 404 / 500) and time taken are visible.
  app.use((req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      // Docker's healthcheck polls /health every minute; keep it out of the log.
      if (req.path === '/health') return;
      logger.info(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started} ms)`);
    });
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
