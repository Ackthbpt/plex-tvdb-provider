/**
 * Print a raw TVDB API response, for debugging what TVDB actually returns.
 *
 *   npm run raw -- /episodes/297999/extended
 *   npm run raw -- "/series/78874/extended?meta=translations"
 *
 * Uses the same .env credentials as the server. One login + one request.
 */
import { config, validateConfig } from '../src/config';

async function main() {
  validateConfig();
  const path = process.argv[2];
  if (!path || !path.startsWith('/')) {
    console.log('Usage: npm run raw -- /path/on/tvdb/api');
    process.exit(1);
  }

  const body: Record<string, string> = { apikey: config.tvdb.apiKey };
  if (config.tvdb.pin) body.pin = config.tvdb.pin;
  const login = await fetch(`${config.tvdb.baseUrl}/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!login.ok) throw new Error(`Login failed: HTTP ${login.status}`);
  const token = ((await login.json()) as { data: { token: string } }).data.token;

  const res = await fetch(`${config.tvdb.baseUrl}${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
  });
  console.log(JSON.stringify(await res.json(), null, 2));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
