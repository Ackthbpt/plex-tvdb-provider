/**
 * ratingKeys and GUIDs.
 *
 * A ratingKey is our own id for an item; Plex hands it back when it wants
 * details. Plex only allows [A-Za-z0-9_-]. Formats:
 *
 *   show:    tvdb-show-{seriesId}
 *   season:  tvdb-season-{seriesId}-{order}-{seasonNumber}
 *   episode: tvdb-episode-{seriesId}-{order}-{seasonNumber}-{episodeNumber}
 *
 * The ordering is part of season/episode keys because "Season 2, Episode 3"
 * is a different episode in DVD order than in aired order.
 */
import { PROVIDER_ID, PATHS } from './provider';
import { MetadataTypeString } from './models/Metadata';

export type ParsedKey =
  | { type: 'show'; seriesId: number }
  | { type: 'season'; seriesId: number; order: string; season: number }
  | { type: 'episode'; seriesId: number; order: string; season: number; episode: number };

export const showKey = (seriesId: number) => `tvdb-show-${seriesId}`;
export const seasonKey = (seriesId: number, order: string, season: number) =>
  `tvdb-season-${seriesId}-${order}-${season}`;
export const episodeKey = (seriesId: number, order: string, season: number, episode: number) =>
  `tvdb-episode-${seriesId}-${order}-${season}-${episode}`;

export function parseKey(key: string): ParsedKey | null {
  let m = key.match(/^tvdb-show-(\d+)$/);
  if (m) return { type: 'show', seriesId: +m[1] };

  m = key.match(/^tvdb-season-(\d+)-([a-z]+)-(\d+)$/);
  if (m) return { type: 'season', seriesId: +m[1], order: m[2], season: +m[3] };

  m = key.match(/^tvdb-episode-(\d+)-([a-z]+)-(\d+)-(\d+)$/);
  if (m) return { type: 'episode', seriesId: +m[1], order: m[2], season: +m[3], episode: +m[4] };

  return null;
}

export const guidFor = (type: MetadataTypeString, ratingKey: string) =>
  `${PROVIDER_ID}://${type}/${ratingKey}`;

export const metadataPath = (ratingKey: string) => `${PATHS.METADATA}/${ratingKey}`;
export const childrenPath = (ratingKey: string) => `${PATHS.METADATA}/${ratingKey}/children`;
