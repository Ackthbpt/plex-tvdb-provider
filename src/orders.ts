/**
 * Episode orderings.
 *
 * TVDB calls them "season types" and identifies them by slug:
 *   official (Aired), dvd, absolute, alternate, regional, altdvd, alttwo
 *
 * Plex calls them "SeasonType" objects with an ASCII id that Plex passes back
 * to us as the `episodeOrder` query parameter. The ids for aired/DVD/absolute
 * follow the examples in Plex's own spec (tvdbAiring, tvdbDvd, tvdbAbsolute).
 */
import { SeasonType } from './models/Metadata';
import { TvdbSeasonType, TvdbSeriesExtended } from './tvdb/types';

interface OrderDef {
  tvdb: string; // TVDB slug
  plexId: string; // Plex SeasonType id
  tag: string; // short label
}

export const ORDERS: OrderDef[] = [
  { tvdb: 'official', plexId: 'tvdbAiring', tag: 'Aired' },
  { tvdb: 'dvd', plexId: 'tvdbDvd', tag: 'DVD' },
  { tvdb: 'absolute', plexId: 'tvdbAbsolute', tag: 'Absolute' },
  { tvdb: 'alternate', plexId: 'tvdbAlternate', tag: 'Alternate' },
  { tvdb: 'regional', plexId: 'tvdbRegional', tag: 'Regional' },
  { tvdb: 'altdvd', plexId: 'tvdbAltDvd', tag: 'Alternate DVD' },
  { tvdb: 'alttwo', plexId: 'tvdbAltTwo', tag: 'Alternate 2' },
];

const STANDARD = new Set(['official', 'dvd', 'absolute']);
const BY_TVDB = new Map(ORDERS.map((o) => [o.tvdb, o]));
const BY_PLEX = new Map(ORDERS.map((o) => [o.plexId.toLowerCase(), o]));

export function isKnownTvdbOrder(slug: string): boolean {
  return BY_TVDB.has(slug);
}

/** The TVDB slug for the series' default ordering (usually "official"). */
export function defaultOrderFor(series: TvdbSeriesExtended): string {
  const def = series.seasonTypes?.find((t) => t.id === series.defaultSeasonType);
  return def?.type && isKnownTvdbOrder(def.type) ? def.type : 'official';
}

/**
 * Work out which TVDB ordering a request wants.
 *  - no episodeOrder           -> the series default
 *  - one of our Plex ids       -> that ordering
 *  - a bare TVDB slug ("dvd")  -> accepted too, handy for manual testing
 *  - anything else             -> null (caller returns no seasons, per spec)
 */
export function resolveOrder(
  episodeOrder: string | undefined,
  series: TvdbSeriesExtended
): string | null {
  if (!episodeOrder) return defaultOrderFor(series);
  const byPlex = BY_PLEX.get(episodeOrder.toLowerCase());
  if (byPlex) return byPlex.tvdb;
  if (isKnownTvdbOrder(episodeOrder)) return episodeOrder;
  return null;
}

/** Orderings that actually exist for this series, as Plex SeasonType objects. */
export function seasonTypesFor(series: TvdbSeriesExtended): SeasonType[] {
  const present = new Map<string, TvdbSeasonType>();
  for (const t of series.seasonTypes ?? []) {
    if (t.type) present.set(t.type, t);
  }
  // Older records may not list seasonTypes; infer from the seasons themselves.
  for (const s of series.seasons ?? []) {
    if (s.type?.type && !present.has(s.type.type)) present.set(s.type.type, s.type);
  }

  return ORDERS.filter((o) => present.has(o.tvdb)).map((o) => {
    // TVDB names alternate-type orders (e.g. "Netflix"); show that name for
    // those only. Standard orders get our labels, even though TVDB also gives
    // them names like "Aired Order", so the list stays consistent.
    const alt = STANDARD.has(o.tvdb) ? undefined : present.get(o.tvdb)?.alternateName;
    const label = alt || o.tag;
    return { id: o.plexId, source: 'tvdb', tag: label, title: `TheTVDB (${label})` };
  });
}
