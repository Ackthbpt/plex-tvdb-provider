/**
 * Tiny leveled logger. Writes to stdout so `docker logs` picks it up.
 */
const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 } as const;
type Level = keyof typeof LEVELS;

const current: number = LEVELS[(process.env.LOG_LEVEL as Level) || 'info'] ?? LEVELS.info;

function log(level: Level, msg: string): void {
  if (LEVELS[level] <= current) {
    console.log(`${new Date().toISOString()} [${level}] ${msg}`);
  }
}

export const logger = {
  error: (m: string) => log('error', m),
  warn: (m: string) => log('warn', m),
  info: (m: string) => log('info', m),
  debug: (m: string) => log('debug', m),
};
