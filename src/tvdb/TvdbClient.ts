/**
 * TheTVDB v4 API client.
 *
 * Handles everything about talking to TVDB politely:
 *  - logs in with your API key + subscriber PIN, reuses the token
 *    (tokens are valid for 1 month; we refresh after 25 days or on a 401)
 *  - throttles requests (see util/throttle.ts)
 *  - retries on 429 / 5xx / network errors with backoff, honoring Retry-After
 *  - caches every answer (see util/cache.ts)
 *
 * Read-only: this client never writes anything to TVDB.
 */
import { TtlCache } from '../util/cache';
import { Throttle, sleep } from '../util/throttle';
import { logger } from '../util/logger';
import {
  TvdbEnvelope,
  TvdbSeriesExtended,
  TvdbEpisode,
  TvdbEpisodeExtended,
  TvdbSeasonExtended,
  TvdbSearchResult,
  TvdbArtworkType,
  TvdbRemoteIdResult,
} from './types';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/** How long each kind of answer is reused before asking TVDB again. */
export const TTL = {
  search: DAY,
  series: 12 * HOUR,
  episodes: 6 * HOUR,
  episode: DAY,
  season: DAY,
  staticLists: 7 * DAY, // artwork types etc.
};

const TOKEN_MAX_AGE_MS = 25 * DAY;
const MAX_RETRIES = 3;

export class TvdbNotFoundError extends Error {
  constructor(path: string) {
    super(`TVDB: not found: ${path}`);
    this.name = 'TvdbNotFoundError';
  }
}

export interface TvdbClientOptions {
  baseUrl: string;
  apiKey: string;
  pin?: string;
  maxConcurrent: number;
  minIntervalMs: number;
  /** Injected for tests; defaults to the global fetch. */
  fetchImpl?: typeof fetch;
  /** Base backoff in ms (tests set this to 0). */
  backoffMs?: number;
}

/**
 * The methods the rest of the app uses. Tests provide a fake implementation.
 */
export interface TvdbApi {
  searchSeries(query: string, year?: number): Promise<TvdbSearchResult[]>;
  findSeriesByRemoteId(remoteId: string): Promise<number | undefined>;
  getSeriesExtended(id: number): Promise<TvdbSeriesExtended>;
  getSeriesEpisodes(id: number, seasonType: string, lang?: string): Promise<TvdbEpisode[]>;
  getEpisodeExtended(id: number): Promise<TvdbEpisodeExtended>;
  getSeasonExtended(id: number): Promise<TvdbSeasonExtended>;
  getArtworkTypes(): Promise<TvdbArtworkType[]>;
}

export class TvdbClient implements TvdbApi {
  private token: string | null = null;
  private tokenIssuedAt = 0;
  private loginPromise: Promise<string> | null = null;
  private cache = new TtlCache();
  private throttle: Throttle;
  private fetchImpl: typeof fetch;
  private backoffMs: number;

  constructor(private opts: TvdbClientOptions) {
    this.throttle = new Throttle(opts.maxConcurrent, opts.minIntervalMs);
    this.fetchImpl = opts.fetchImpl ?? fetch;
    this.backoffMs = opts.backoffMs ?? 1000;
  }

  // ---------------------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------------------

  /** Series search. If a year filter returns nothing, retry without it. */
  async searchSeries(query: string, year?: number): Promise<TvdbSearchResult[]> {
    const key = `search:${query.toLowerCase()}:${year ?? ''}`;
    return this.cache.getOrLoad(key, TTL.search, async () => {
      const params = new URLSearchParams({ query, type: 'series', limit: '10' });
      if (year) params.set('year', String(year));
      const res = await this.get<TvdbSearchResult[]>(`/search?${params}`);
      if ((res.data?.length ?? 0) === 0 && year) {
        return this.searchSeries(query);
      }
      return res.data ?? [];
    });
  }

  /** Look up a series by an IMDb / TMDB / etc id. Returns the TVDB series id. */
  async findSeriesByRemoteId(remoteId: string): Promise<number | undefined> {
    return this.cache.getOrLoad(`remote:${remoteId}`, TTL.search, async () => {
      try {
        const res = await this.get<TvdbRemoteIdResult[]>(
          `/search/remoteid/${encodeURIComponent(remoteId)}`
        );
        return res.data?.find((r) => r.series?.id)?.series?.id;
      } catch (err) {
        if (err instanceof TvdbNotFoundError) return undefined;
        throw err;
      }
    });
  }

  /** Full series record including all translations, seasons, artwork, cast. */
  async getSeriesExtended(id: number): Promise<TvdbSeriesExtended> {
    return this.cache.getOrLoad(`series:${id}`, TTL.series, async () => {
      const res = await this.get<TvdbSeriesExtended>(`/series/${id}/extended?meta=translations`);
      return res.data;
    });
  }

  /**
   * Every episode of a series in the given ordering ("official", "dvd",
   * "absolute", ...). TVDB pages this endpoint; we fetch all pages.
   *
   * If a language is given we ask for translated names/overviews. If that
   * variant doesn't return episodes, we fall back to the untranslated list.
   */
  async getSeriesEpisodes(id: number, seasonType: string, lang?: string): Promise<TvdbEpisode[]> {
    const key = `episodes:${id}:${seasonType}:${lang ?? ''}`;
    return this.cache.getOrLoad(key, TTL.episodes, async () => {
      if (lang) {
        const translated = await this.fetchAllEpisodePages(
          `/series/${id}/episodes/${seasonType}/${lang}`
        );
        if (translated.length > 0) return translated;
        logger.debug(`No translated episodes for ${id}/${seasonType}/${lang}; using default`);
      }
      return this.fetchAllEpisodePages(`/series/${id}/episodes/${seasonType}`);
    });
  }

  async getEpisodeExtended(id: number): Promise<TvdbEpisodeExtended> {
    return this.cache.getOrLoad(`episode:${id}`, TTL.episode, async () => {
      const res = await this.get<TvdbEpisodeExtended>(`/episodes/${id}/extended?meta=translations`);
      return res.data;
    });
  }

  async getSeasonExtended(id: number): Promise<TvdbSeasonExtended> {
    return this.cache.getOrLoad(`season:${id}`, TTL.season, async () => {
      const res = await this.get<TvdbSeasonExtended>(`/seasons/${id}/extended`);
      return res.data;
    });
  }

  async getArtworkTypes(): Promise<TvdbArtworkType[]> {
    return this.cache.getOrLoad('artworkTypes', TTL.staticLists, async () => {
      const res = await this.get<TvdbArtworkType[]>('/artwork/types');
      return res.data ?? [];
    });
  }

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private async fetchAllEpisodePages(path: string): Promise<TvdbEpisode[]> {
    const all: TvdbEpisode[] = [];
    // Hard stop so a misbehaving API can't loop us forever.
    for (let page = 0; page < 100; page++) {
      const res = await this.get<{ episodes?: TvdbEpisode[] }>(`${path}?page=${page}`);
      const episodes = res.data?.episodes ?? [];
      all.push(...episodes);
      if (episodes.length === 0 || !res.links?.next) break;
    }
    return all;
  }

  private async getToken(forceRefresh = false): Promise<string> {
    const fresh = this.token && Date.now() - this.tokenIssuedAt < TOKEN_MAX_AGE_MS;
    if (fresh && !forceRefresh) return this.token!;

    // Only one login at a time, even if many requests need a token at once.
    if (!this.loginPromise) {
      this.loginPromise = this.login().finally(() => {
        this.loginPromise = null;
      });
    }
    return this.loginPromise;
  }

  private async login(): Promise<string> {
    logger.info('TVDB: logging in');
    const body: Record<string, string> = { apikey: this.opts.apiKey };
    if (this.opts.pin) body.pin = this.opts.pin;

    const res = await this.throttle.run(() =>
      this.fetchImpl(`${this.opts.baseUrl}/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
      })
    );
    if (!res.ok) {
      throw new Error(`TVDB login failed: HTTP ${res.status}. Check TVDB_API_KEY / TVDB_PIN.`);
    }
    const json = (await res.json()) as TvdbEnvelope<{ token?: string }>;
    const token = json.data?.token;
    if (!token) throw new Error('TVDB login returned no token');

    this.token = token;
    this.tokenIssuedAt = Date.now();
    return token;
  }

  /** GET with auth, throttle, and retry. Throws TvdbNotFoundError on 404. */
  private async get<T>(path: string): Promise<TvdbEnvelope<T>> {
    let reauthed = false;

    for (let attempt = 0; ; attempt++) {
      const token = await this.getToken();
      let res: Response;
      try {
        logger.debug(`TVDB GET ${path}`);
        res = await this.throttle.run(() =>
          this.fetchImpl(`${this.opts.baseUrl}${path}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
          })
        );
      } catch (err) {
        // Network error: retry with backoff.
        if (attempt < MAX_RETRIES) {
          await this.backoff(attempt);
          continue;
        }
        throw err;
      }

      if (res.ok) {
        return (await res.json()) as TvdbEnvelope<T>;
      }
      if (res.status === 404) {
        throw new TvdbNotFoundError(path);
      }
      if (res.status === 401 && !reauthed) {
        // Token expired or revoked: log in again once.
        reauthed = true;
        await this.getToken(true);
        continue;
      }
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
        const retryAfter = parseInt(res.headers.get('retry-after') || '', 10);
        logger.warn(`TVDB HTTP ${res.status} on ${path}; retrying`);
        await this.backoff(attempt, Number.isFinite(retryAfter) ? retryAfter * 1000 : undefined);
        continue;
      }
      throw new Error(`TVDB HTTP ${res.status} on ${path}`);
    }
  }

  private backoff(attempt: number, explicitMs?: number): Promise<void> {
    return sleep(explicitMs ?? this.backoffMs * 2 ** attempt);
  }
}
