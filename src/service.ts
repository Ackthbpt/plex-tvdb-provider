/**
 * The provider's brains: answers Plex's match and metadata requests using the
 * TVDB client and the mapper.
 */
import { TvdbApi } from './tvdb/TvdbClient';
import { TvdbEpisode, TvdbSeriesExtended } from './tvdb/types';
import { MetadataResponse, Metadata } from './models/Metadata';
import { PROVIDER_ID } from './provider';
import { parseKey } from './ids';
import { resolveOrder, isKnownTvdbOrder } from './orders';
import { plexLangToTvdb, plexCountryToTvdb } from './util/lang';
import {
  MapContext,
  mapShow,
  mapSeason,
  mapEpisode,
  mapSearchResult,
  findSeasonRecord,
  pickTranslation,
} from './mapper';

/** Body of POST /library/metadata/matches (see docs/plex-spec/API Endpoints.md). */
export interface MatchRequest {
  type: number; // 2 = show, 3 = season, 4 = episode
  title?: string;
  parentTitle?: string;
  grandparentTitle?: string;
  year?: number;
  guid?: string;
  index?: number;
  parentIndex?: number;
  date?: string;
  filename?: string;
  manual?: number;
  includeChildren?: number;
  episodeOrder?: string;
}

export interface RequestOptions {
  plexLanguage?: string; // e.g. "en-US"
  plexCountry?: string; // e.g. "US"
  includeChildren?: boolean;
  episodeOrder?: string;
}

export interface Paging {
  size: number; // X-Plex-Container-Size (default 20)
  start: number; // X-Plex-Container-Start, 1-based (default 1)
}

/** Thrown for things Plex should see as 404. */
export class NotFoundError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'NotFoundError';
  }
}

/** Thrown for things Plex should see as 400. */
export class BadRequestError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'BadRequestError';
  }
}

export class ProviderService {
  constructor(private tvdb: TvdbApi, private defaultLanguage = 'eng') {}

  // ===========================================================================
  // Match
  // ===========================================================================

  async match(req: MatchRequest, opts: RequestOptions): Promise<MetadataResponse> {
    switch (Number(req.type)) {
      case 2:
        return this.matchShow(req, opts);
      case 3:
        return this.matchSeason(req, opts);
      case 4:
        return this.matchEpisode(req, opts);
      default:
        throw new BadRequestError(`Unsupported type: ${req.type}`);
    }
  }

  private async matchShow(req: MatchRequest, opts: RequestOptions): Promise<MetadataResponse> {
    const ctx = await this.context(opts);

    // Manual "Fix Match" search in Plex: return a ranked list of candidates.
    if (Number(req.manual) === 1) {
      if (!req.title) throw new BadRequestError('title is required');
      const results = await this.tvdb.searchSeries(req.title, req.year);
      const items = results
        .map((r) => mapSearchResult(r, ctx.lang))
        .filter((m): m is NonNullable<typeof m> => m !== null);
      return container(items);
    }

    const seriesId = await this.findSeriesId(req.guid, req.title, req.year);
    if (!seriesId) return container([]);

    const series = await this.tvdb.getSeriesExtended(seriesId);
    const show = mapShow(series, ctx);
    if (Number(req.includeChildren) === 1) {
      const seasons = await this.seasonsFor(series, req.episodeOrder ?? opts.episodeOrder, ctx);
      show.Children = { size: seasons.length, Metadata: seasons };
    }
    return container([show]);
  }

  private async matchSeason(req: MatchRequest, opts: RequestOptions): Promise<MetadataResponse> {
    if (req.index === undefined) throw new BadRequestError('index is required');
    const ctx = await this.context(opts);

    const seriesId = await this.findSeriesId(req.guid, req.parentTitle, req.year);
    if (!seriesId) return container([]);
    const series = await this.tvdb.getSeriesExtended(seriesId);

    const order = resolveOrder(req.episodeOrder ?? opts.episodeOrder, series);
    if (!order) return container([]);

    const episodes = await this.tvdb.getSeriesEpisodes(seriesId, order, ctx.lang);
    const inSeason = episodes.filter((e) => e.seasonNumber === Number(req.index));
    if (inSeason.length === 0 && !findSeasonRecord(series, order, Number(req.index))) {
      return container([]);
    }

    return container([
      mapSeason(series, order, Number(req.index), inSeason, ctx, {
        includeChildren: Number(req.includeChildren) === 1,
      }),
    ]);
  }

  private async matchEpisode(req: MatchRequest, opts: RequestOptions): Promise<MetadataResponse> {
    const hasIndexes = req.index !== undefined && req.parentIndex !== undefined;
    if (!hasIndexes && !req.date) {
      throw new BadRequestError('Episode matching needs (index + parentIndex) or date');
    }
    const ctx = await this.context(opts);

    const seriesId = await this.findSeriesId(req.guid, req.grandparentTitle, req.year);
    if (!seriesId) return container([]);
    const series = await this.tvdb.getSeriesExtended(seriesId);

    const order = resolveOrder(req.episodeOrder ?? opts.episodeOrder, series);
    if (!order) return container([]);

    const episodes = await this.tvdb.getSeriesEpisodes(seriesId, order, ctx.lang);
    const found = hasIndexes
      ? findByIndex(episodes, order, Number(req.parentIndex), Number(req.index))
      : episodes.find((e) => e.aired === req.date);

    return container(found ? [mapEpisode(series, order, found, ctx)] : []);
  }

  /**
   * Resolve a TVDB series id from, in order of preference:
   *  1. a tvdb:// guid (exact)
   *  2. an imdb:// or tmdb:// guid (via TVDB's remote-id search)
   *  3. our own guid / ratingKey (when Plex re-matches an item we provided)
   *  4. a title (+ year) search; best hit wins
   */
  private async findSeriesId(
    guid: string | undefined,
    title: string | undefined,
    year: number | undefined
  ): Promise<number | undefined> {
    if (guid) {
      const m = guid.match(/^([a-z0-9.]+):\/\/(.+)$/i);
      if (m) {
        const [, scheme, rest] = m;
        if (scheme === 'tvdb' && /^\d+$/.test(rest)) return Number(rest);
        if (scheme === 'imdb' || scheme === 'tmdb') {
          const id = await this.tvdb.findSeriesByRemoteId(rest);
          if (id) return id;
        }
        if (scheme === PROVIDER_ID) {
          const parsed = parseKey(rest.split('/').pop() ?? '');
          if (parsed) return parsed.seriesId;
        }
      }
    }
    if (!title) return undefined;
    const results = await this.tvdb.searchSeries(title, year ? Number(year) : undefined);
    for (const r of results) {
      const id = Number(r.tvdb_id ?? r.id?.replace(/\D/g, ''));
      if (id) return id;
    }
    return undefined;
  }

  // ===========================================================================
  // Metadata by ratingKey
  // ===========================================================================

  async getMetadata(ratingKey: string, opts: RequestOptions): Promise<MetadataResponse> {
    const parsed = this.parse(ratingKey);
    const ctx = await this.context(opts);
    const series = await this.tvdb.getSeriesExtended(parsed.seriesId);

    if (parsed.type === 'show') {
      const show = mapShow(series, ctx);
      if (opts.includeChildren) {
        const seasons = await this.seasonsFor(series, opts.episodeOrder, ctx);
        show.Children = { size: seasons.length, Metadata: seasons };
      }
      return container([show]);
    }

    const episodes = await this.tvdb.getSeriesEpisodes(parsed.seriesId, parsed.order, ctx.lang);

    if (parsed.type === 'season') {
      const inSeason = episodes.filter((e) => e.seasonNumber === parsed.season);
      const record = findSeasonRecord(series, parsed.order, parsed.season);
      if (inSeason.length === 0 && !record) throw new NotFoundError(`No such season: ${ratingKey}`);

      // Season overviews live on the season's own record.
      let summary: string | undefined;
      if (record) {
        const full = await this.tvdb.getSeasonExtended(record.id).catch(() => undefined);
        summary = pickTranslation(full?.translations, ctx.lang)?.overview || undefined;
      }
      return container([
        mapSeason(series, parsed.order, parsed.season, inSeason, ctx, {
          summary,
          includeChildren: opts.includeChildren,
        }),
      ]);
    }

    // Episode: also fetch the full record for credits and translations.
    const ep = episodes.find((e) => e.seasonNumber === parsed.season && e.number === parsed.episode);
    if (!ep) throw new NotFoundError(`No such episode: ${ratingKey}`);
    const extended = await this.tvdb.getEpisodeExtended(ep.id).catch(() => undefined);
    return container([mapEpisode(series, parsed.order, ep, ctx, extended)]);
  }

  /** Seasons of a show, or episodes of a season, paged. */
  async getChildren(ratingKey: string, opts: RequestOptions, paging: Paging): Promise<MetadataResponse> {
    const parsed = this.parse(ratingKey);
    const ctx = await this.context(opts);
    const series = await this.tvdb.getSeriesExtended(parsed.seriesId);

    if (parsed.type === 'show') {
      return page(await this.seasonsFor(series, opts.episodeOrder, ctx), paging);
    }
    if (parsed.type === 'season') {
      const episodes = await this.tvdb.getSeriesEpisodes(parsed.seriesId, parsed.order, ctx.lang);
      const items = episodes
        .filter((e) => e.seasonNumber === parsed.season)
        .map((e) => mapEpisode(series, parsed.order, e, ctx));
      return page(items, paging);
    }
    throw new BadRequestError('Episodes have no children');
  }

  /** All episodes of a show, paged. */
  async getGrandchildren(ratingKey: string, opts: RequestOptions, paging: Paging): Promise<MetadataResponse> {
    const parsed = this.parse(ratingKey);
    if (parsed.type !== 'show') throw new BadRequestError('Only shows have grandchildren');
    const ctx = await this.context(opts);
    const series = await this.tvdb.getSeriesExtended(parsed.seriesId);

    const order = resolveOrder(opts.episodeOrder, series);
    if (!order) return page([], paging);
    const episodes = await this.tvdb.getSeriesEpisodes(parsed.seriesId, order, ctx.lang);
    return page(sortEpisodes(episodes).map((e) => mapEpisode(series, order, e, ctx)), paging);
  }

  // ===========================================================================
  // Helpers
  // ===========================================================================

  /** Season list for a show in the requested ordering (empty if unknown ordering). */
  private async seasonsFor(
    series: TvdbSeriesExtended,
    episodeOrder: string | undefined,
    ctx: MapContext
  ): Promise<Metadata[]> {
    const order = resolveOrder(episodeOrder, series);
    if (!order) return [];
    const episodes = await this.tvdb.getSeriesEpisodes(series.id, order, ctx.lang);

    // Seasons that have episodes, plus empty-but-defined seasons from TVDB.
    const numbers = new Set(episodes.map((e) => e.seasonNumber));
    for (const s of series.seasons ?? []) {
      if (s.type?.type === order) numbers.add(s.number);
    }
    return [...numbers]
      .sort((a, b) => a - b)
      .map((n) =>
        mapSeason(series, order, n, episodes.filter((e) => e.seasonNumber === n), ctx)
      );
  }

  private parse(ratingKey: string) {
    const parsed = parseKey(ratingKey);
    if (!parsed) throw new NotFoundError(`Unknown ratingKey: ${ratingKey}`);
    if (parsed.type !== 'show' && !isKnownTvdbOrder(parsed.order)) {
      throw new NotFoundError(`Unknown ordering in ratingKey: ${ratingKey}`);
    }
    return parsed;
  }

  private async context(opts: RequestOptions): Promise<MapContext> {
    return {
      lang: plexLangToTvdb(opts.plexLanguage, this.defaultLanguage),
      country: plexCountryToTvdb(opts.plexCountry),
      plexCountry: (opts.plexCountry || 'US').toUpperCase(),
      artworkTypes: await this.tvdb.getArtworkTypes().catch(() => []),
    };
  }
}

// -----------------------------------------------------------------------------
// Module helpers
// -----------------------------------------------------------------------------

/**
 * Find an episode by season + episode number within an ordering.
 *
 * Absolute order is effectively one long list. Files named "Show - 123.mkv"
 * typically arrive as season 1 (or 0), episode 123, so for absolute order and
 * season <= 1 we also accept a match on the episode number alone. We do NOT
 * do this for S03E05-style requests: that would silently pick the wrong
 * episode when files are named in a different order than the one selected.
 */
export function findByIndex(
  episodes: TvdbEpisode[],
  order: string,
  season: number,
  episode: number
): TvdbEpisode | undefined {
  const exact = episodes.find((e) => e.seasonNumber === season && e.number === episode);
  if (exact || order !== 'absolute' || season > 1) return exact;
  return (
    episodes.find((e) => e.seasonNumber > 0 && e.number === episode) ??
    episodes.find((e) => e.absoluteNumber === episode)
  );
}

function sortEpisodes(eps: TvdbEpisode[]): TvdbEpisode[] {
  return [...eps].sort((a, b) => a.seasonNumber - b.seasonNumber || a.number - b.number);
}

function container(items: Metadata[]): MetadataResponse {
  return {
    MediaContainer: {
      offset: 0,
      totalSize: items.length,
      identifier: PROVIDER_ID,
      size: items.length,
      Metadata: items,
    },
  };
}

/** Apply Plex paging. `start` is 1-based per the spec. */
function page(items: Metadata[], paging: Paging): MetadataResponse {
  const offset = Math.max(0, paging.start - 1);
  const slice = items.slice(offset, offset + paging.size);
  return {
    MediaContainer: {
      offset,
      totalSize: items.length,
      identifier: PROVIDER_ID,
      size: slice.length,
      Metadata: slice,
    },
  };
}
