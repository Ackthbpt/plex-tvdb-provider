/**
 * All settings come from environment variables (or a .env file).
 * See .env.example for descriptions.
 */
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

function int(name: string, fallback: number): number {
  const raw = process.env[name];
  const n = raw ? parseInt(raw, 10) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  tvdb: {
    baseUrl: process.env.TVDB_BASE_URL || 'https://api4.thetvdb.com/v4',
    apiKey: process.env.TVDB_API_KEY || '',
    pin: process.env.TVDB_PIN || '',
    maxConcurrent: int('TVDB_MAX_CONCURRENT', 4),
    minIntervalMs: int('TVDB_MIN_INTERVAL_MS', 100),
  },
  server: {
    port: int('PORT', 3000),
  },
  defaultLanguage: process.env.DEFAULT_LANGUAGE || 'eng',
  logLevel: process.env.LOG_LEVEL || 'info',
};

export function validateConfig(): void {
  if (!config.tvdb.apiKey) {
    throw new Error('TVDB_API_KEY is not set (see .env.example)');
  }
}
