/**
 * Entry point: `npm start` (after `npm run build`) or `npm run dev`.
 */
import { config, validateConfig } from './config';
import { createApp } from './app';
import { ProviderService } from './service';
import { TvdbClient } from './tvdb/TvdbClient';
import { BASE_PATH } from './provider';
import { logger } from './util/logger';

try {
  validateConfig();
} catch (err) {
  console.error(`Configuration error: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
}

const tvdb = new TvdbClient({
  baseUrl: config.tvdb.baseUrl,
  apiKey: config.tvdb.apiKey,
  pin: config.tvdb.pin,
  maxConcurrent: config.tvdb.maxConcurrent,
  minIntervalMs: config.tvdb.minIntervalMs,
});

const app = createApp(new ProviderService(tvdb, config.defaultLanguage));

app.listen(config.server.port, () => {
  logger.info(`TVDB provider listening on port ${config.server.port}`);
  logger.info(`Provider URL for Plex: http://<this-host>:${config.server.port}${BASE_PATH}`);
});
