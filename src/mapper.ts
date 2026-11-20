/**
 * Turns TVDB records into Plex Metadata objects.
 *
 * Pure functions, no network calls: everything needed is passed in.
 * That keeps this file easy to test with fixture data.
 */
import {
  ShowMetadata,
  SeasonMetadata,
  EpisodeMetadata,
  Image,
  Person,
  Guid,
} from './models/Metadata';
import {
  TvdbSeriesExtended,
  TvdbEpisode,
  TvdbEpisodeExtended,
  TvdbSeason,
  TvdbTranslation,
  TvdbArtwork,
  TvdbArtworkType,
  TvdbCharacter,
  TvdbRemoteId,
  TvdbSearchResult,
} from './tvdb/types';
import { showKey, seasonKey, episodeKey, guidFor, metadataPath, childrenPath } from './ids';
import { seasonTypesFor } from './orders';

/** Request context shared by all mapping functions. */
export interface MapContext {
  lang: string; // TVDB 3-letter language, e.g. "eng"
  country: string; // TVDB 3-letter country, e.g. "usa"
  plexCountry: string; // Plex 2-letter country, e.g. "US"
  artworkTypes: TvdbArtworkType[];
}

const ARTWORK_HOST = 'https://artworks.thetvdb.com';

// -----------------------------------------------------------------------------
// Small helpers
// -----------------------------------------------------------------------------

/** TVDB usually returns full image URLs, but older records can be relative paths. */
export function imageUrl(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (/^https?:\/\//i.test(path)) return path;
  return `${ARTWORK_HOST}${path.startsWith('/') ? '' : '/banners/'}${path}`;
}

function toInt(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const n = typeof value === 'number' ? value : parseInt(value, 10);
  return Number.isFinite(n) ? n : undefined;
}

const minutesToMs = (m: number | null | undefined) => (m ? m * 60 * 1000 : undefined);

/** Find the translation for `lang`, falling back to English. */
export function pickTranslation(
  list: TvdbTranslation[] | undefined,
  lang: string
): TvdbTranslation | undefined {
  if (!list?.length) return undefined;
  const real = list.filter((t) => !t.isAlias);
  return real.find((t) => t.language === lang) ?? real.find((t) => t.language === 'eng');
}

function externalGuids(tvdbId: number, remoteIds: TvdbRemoteId[] | undefined): Guid[] {
  const guids: Guid[] = [{ id: `tvdb://${tvdbId}` }];
  for (const r of remoteIds ?? []) {
    if (!r.id || !r.sourceName) continue;
    if (/imdb/i.test(r.sourceName)) guids.push({ id: `imdb://${r.id}` });
    else if (/themoviedb|tmdb/i.test(r.sourceName)) guids.push({ id: `tmdb://${r.id}` });
  }
  // De-duplicate (TVDB occasionally lists the same id twice).
  return [...new Map(guids.map((g) => [g.id, g])).values()];
}

/**
 * Plex wants US ratings as-is ("TV-14") and others prefixed with the 2-letter
 * country ("gb/15"). Prefer the requester's country, then the US.
 */
function contentRating(series: TvdbSeriesExtended, ctx: MapContext): string | undefined {
  const ratings = (series.contentRatings ?? []).filter((r) => r.name);
  const mine = ratings.find((r) => r.country?.toLowerCase() === ctx.country);
  if (mine) {
    return ctx.country === 'usa' ? mine.name : `${ctx.plexCountry.toLowerCase()}/${mine.name}`;
  }
  return ratings.find((r) => r.country?.toLowerCase() === 'usa')?.name;
}

/** Split TVDB "characters" (cast and crew) into Plex's people arrays. */
function people(characters: TvdbCharacter[] | undefined) {
  const role: Person[] = [];
  const director: Person[] = [];
  const writer: Person[] = [];
  const producer: Person[] = [];

  const sorted = [...(characters ?? [])].sort((a, b) => (a.sort ?? 999) - (b.sort ?? 999));
  for (const c of sorted) {
    const name = c.personName;
    if (!name) continue;
    const thumb = imageUrl(c.personImgURL) ?? imageUrl(c.image);
    const kind = (c.peopleType ?? '').toLowerCase();

    if (kind === 'actor' || kind === 'guest star') {
      role.push({ tag: name, role: c.name ?? undefined, thumb, order: role.length + 1 });
    } else if (kind === 'director') {
      director.push({ tag: name, thumb });
    } else if (kind === 'writer') {
      writer.push({ tag: name, thumb });
    } else if (kind.includes('producer')) {
      producer.push({ tag: name, thumb, role: c.peopleType ?? undefined });
    }
  }

  const orUndef = (a: Person[]) => (a.length ? a : undefined);
  return {
    Role: orUndef(role),
    Director: orUndef(director),
    Writer: orUndef(writer),
    Producer: orUndef(producer),
  };
}

// -----------------------------------------------------------------------------
// Artwork
// -----------------------------------------------------------------------------

/** Artwork type ids for a record type whose name matches the pattern. */
function artworkTypeIds(types: TvdbArtworkType[], recordType: string, pattern: RegExp): Set<number> {
  return new Set(
    types
      .filter((t) => t.recordType?.toLowerCase() === recordType)
      .filter((t) => pattern.test(t.name ?? '') || pattern.test(t.slug ?? ''))
      .map((t) => t.id)
  );
}

/**
 * Best artwork of the given types. Preference: requested language, then
 * language-neutral (often textless), then original language; ties broken by
 * TVDB's score.
 */
function bestArtwork(
  artworks: TvdbArtwork[],
  typeIds: Set<number>,
  lang: string,
  originalLang: string | null | undefined
): TvdbArtwork | undefined {
  const rank = (a: TvdbArtwork) =>
    a.language === lang ? 3 : !a.language ? 2 : a.language === originalLang ? 1 : 0;

  return artworks
    .filter((a) => a.type !== undefined && typeIds.has(a.type) && a.image)
    .sort((a, b) => rank(b) - rank(a) || (b.score ?? 0) - (a.score ?? 0))[0];
}

function showImages(series: TvdbSeriesExtended, ctx: MapContext, title: string): Image[] {
  const arts = series.artworks ?? [];
  const types = ctx.artworkTypes;
  const images: Image[] = [];

  const poster = bestArtwork(arts, artworkTypeIds(types, 'series', /poster/i), ctx.lang, series.originalLanguage);
  const background = bestArtwork(arts, artworkTypeIds(types, 'series', /background|fanart/i), ctx.lang, series.originalLanguage);
  const logo = bestArtwork(arts, artworkTypeIds(types, 'series', /clear\s*logo/i), ctx.lang, series.originalLanguage);

  const posterUrl = imageUrl(poster?.image) ?? imageUrl(series.image);
  if (posterUrl) images.push({ type: 'coverPoster', url: posterUrl, alt: title });
  if (background?.image) images.push({ type: 'background', url: imageUrl(background.image)!, alt: title });
  if (logo?.image) images.push({ type: 'clearLogo', url: imageUrl(logo.image)!, alt: title });
  return images;
}

function seasonPoster(
  series: TvdbSeriesExtended,
  season: TvdbSeason | undefined,
  ctx: MapContext
): string | undefined {
  if (!season) return undefined;
  const ofSeason = (series.artworks ?? []).filter((a) => a.seasonId === season.id);
  const best = bestArtwork(ofSeason, artworkTypeIds(ctx.artworkTypes, 'season', /poster/i), ctx.lang, series.originalLanguage);
  return imageUrl(best?.image) ?? imageUrl(season.image);
}

// -----------------------------------------------------------------------------
// Show
// -----------------------------------------------------------------------------

export function showTitle(series: TvdbSeriesExtended, lang: string): string {
  return pickTranslation(series.translations?.nameTranslations, lang)?.name || series.name;
}

export function showThumb(series: TvdbSeriesExtended, ctx: MapContext): string | undefined {
  return showImages(series, ctx, series.name).find((i) => i.type === 'coverPoster')?.url;
}

export function mapShow(series: TvdbSeriesExtended, ctx: MapContext): ShowMetadata {
  const key = showKey(series.id);
  const title = showTitle(series, ctx.lang);
  const summary =
    pickTranslation(series.translations?.overviewTranslations, ctx.lang)?.overview ||
    series.overview ||
    undefined;

  // Original-language title, only when it differs from what we're showing.
  let originalTitle: string | undefined;
  if (series.originalLanguage && series.originalLanguage !== ctx.lang) {
    const orig = series.translations?.nameTranslations?.find(
      (t) => t.language === series.originalLanguage && !t.isAlias
    )?.name;
    if (orig && orig !== title) originalTitle = orig;
  }

  const images = showImages(series, ctx, title);
  const networks = [series.originalNetwork?.name, series.latestNetwork?.name].filter(
    (n, i, all): n is string => !!n && all.indexOf(n) === i
  );
  const studios = (series.companies ?? [])
    .filter((c) => /studio|production/i.test(c.companyType?.companyTypeName ?? ''))
    .map((c) => c.name)
    .filter((n): n is string => !!n);

  return {
    type: 'show',
    ratingKey: key,
    key: childrenPath(key),
    guid: guidFor('show', key),
    title,
    originalTitle,
    originallyAvailableAt: series.firstAired || '',
    year: toInt(series.year) ?? toInt(series.firstAired?.slice(0, 4)),
    summary,
    duration: minutesToMs(series.averageRuntime),
    contentRating: contentRating(series, ctx),
    thumb: images.find((i) => i.type === 'coverPoster')?.url,
    art: images.find((i) => i.type === 'background')?.url,
    studio: studios[0],
    Image: images.length ? images : undefined,
    Genre: series.genres?.filter((g) => g.name).map((g) => ({ tag: g.name! })),
    Guid: externalGuids(series.id, series.remoteIds),
    Network: networks.length ? networks.map((tag) => ({ tag })) : undefined,
    Studio: studios.length ? studios.map((tag) => ({ tag })) : undefined,
    SeasonType: seasonTypesFor(series),
    ...people(series.characters),
  };
}

/**
 * Lightweight show entry from a search hit, used for manual-match result
 * lists so we don't fetch full details for every candidate.
 */
export function mapSearchResult(r: TvdbSearchResult, lang: string): ShowMetadata | null {
  const id = toInt(r.tvdb_id) ?? toInt(r.id?.replace(/\D/g, ''));
  if (!id) return null;
  const key = showKey(id);
  const title = r.translations?.[lang] || r.name || `TVDB ${id}`;
  return {
    type: 'show',
    ratingKey: key,
    key: childrenPath(key),
    guid: guidFor('show', key),
    title,
    originallyAvailableAt: r.first_air_time || '',
    year: toInt(r.year),
    summary: r.overviews?.[lang] || r.overview || undefined,
    thumb: imageUrl(r.image_url) ?? imageUrl(r.thumbnail),
    Guid: [{ id: `tvdb://${id}` }],
  };
}

// -----------------------------------------------------------------------------
// Season
// -----------------------------------------------------------------------------

export function seasonTitle(seasonNumber: number, record?: TvdbSeason): string {
  if (record?.name) return record.name;
  return seasonNumber === 0 ? 'Specials' : `Season ${seasonNumber}`;
}

/**
 * @param episodes the episodes of this season in this ordering (used for the
 *                 air date of the season and, optionally, as Children)
 */
export function mapSeason(
  series: TvdbSeriesExtended,
  order: string,
  seasonNumber: number,
  episodes: TvdbEpisode[],
  ctx: MapContext,
  opts: { summary?: string; includeChildren?: boolean } = {}
): SeasonMetadata {
  const record = findSeasonRecord(series, order, seasonNumber);
  const key = seasonKey(series.id, order, seasonNumber);
  const parentKey = showKey(series.id);
  const firstAired = episodes.map((e) => e.aired).filter(Boolean).sort()[0] ?? '';
  const thumb = seasonPoster(series, record, ctx);

  const season: SeasonMetadata = {
    type: 'season',
    ratingKey: key,
    key: childrenPath(key),
    guid: guidFor('season', key),
    title: seasonTitle(seasonNumber, record),
    originallyAvailableAt: firstAired,
    year: toInt(firstAired.slice(0, 4)),
    summary: opts.summary,
    index: seasonNumber,
    thumb,
    parentRatingKey: parentKey,
    parentKey: metadataPath(parentKey),
    parentGuid: guidFor('show', parentKey),
    parentType: 'show',
    parentTitle: showTitle(series, ctx.lang),
    parentThumb: showThumb(series, ctx),
    Image: thumb ? [{ type: 'coverPoster', url: thumb }] : undefined,
    Guid: record ? [{ id: `tvdb://${record.id}` }] : undefined,
  };

  if (opts.includeChildren) {
    const children = episodes.map((e) => mapEpisode(series, order, e, ctx));
    season.Children = { size: children.length, Metadata: children };
  }
  return season;
}

/** The TVDB season record (for name/image/id) matching an ordering + number. */
export function findSeasonRecord(
  series: TvdbSeriesExtended,
  order: string,
  seasonNumber: number
): TvdbSeason | undefined {
  return series.seasons?.find((s) => s.type?.type === order && s.number === seasonNumber);
}

// -----------------------------------------------------------------------------
// Episode
// -----------------------------------------------------------------------------

/**
 * @param episode   base record from the ordering's episode list (its
 *                  seasonNumber/number are positions in that ordering)
 * @param extended  optional full record with credits and translations
 */
export function mapEpisode(
  series: TvdbSeriesExtended,
  order: string,
  episode: TvdbEpisode,
  ctx: MapContext,
  extended?: TvdbEpisodeExtended
): EpisodeMetadata {
  const s = episode.seasonNumber;
  const e = episode.number;
  const key = episodeKey(series.id, order, s, e);
  const parentKey = seasonKey(series.id, order, s);
  const grandparentKey = showKey(series.id);

  const title =
    pickTranslation(extended?.translations?.nameTranslations, ctx.lang)?.name ||
    episode.name ||
    `Episode ${e}`;
  const summary =
    pickTranslation(extended?.translations?.overviewTranslations, ctx.lang)?.overview ||
    episode.overview ||
    undefined;
  const thumb = imageUrl(episode.image);

  return {
    type: 'episode',
    ratingKey: key,
    key: metadataPath(key),
    guid: guidFor('episode', key),
    title,
    originallyAvailableAt: episode.aired || '',
    year: toInt(episode.aired?.slice(0, 4)),
    summary,
    duration: minutesToMs(episode.runtime),
    thumb,
    index: e,
    parentIndex: s,
    parentRatingKey: parentKey,
    parentKey: metadataPath(parentKey),
    parentGuid: guidFor('season', parentKey),
    parentType: 'season',
    parentTitle: seasonTitle(s, findSeasonRecord(series, order, s)),
    grandparentRatingKey: grandparentKey,
    grandparentKey: metadataPath(grandparentKey),
    grandparentGuid: guidFor('show', grandparentKey),
    grandparentType: 'show',
    grandparentTitle: showTitle(series, ctx.lang),
    grandparentThumb: showThumb(series, ctx),
    Image: thumb ? [{ type: 'snapshot', url: thumb, alt: title }] : undefined,
    Guid: externalGuids(episode.id, extended?.remoteIds),
    ...(extended ? people(extended.characters) : {}),
  };
}
