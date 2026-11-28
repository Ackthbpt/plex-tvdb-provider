/**
 * Types for the JSON this provider sends to Plex.
 *
 * Covers only what a TV provider needs (shows, seasons, episodes). Field
 * names must match what Plex expects; see Plex's Metadata Providers developer
 * documentation (https://developer.plex.tv) for the full contract.
 */

// -----------------------------------------------------------------------------
// Provider definition (GET /tv)
// -----------------------------------------------------------------------------

/** Plex's numeric item types. */
export enum MetadataType {
  SHOW = 2,
  SEASON = 3,
  EPISODE = 4,
}

export enum FeatureType {
  METADATA = 'metadata',
  MATCH = 'match',
}

export interface MediaProvider {
  identifier: string;
  title: string;
  version?: string;
  Types: Array<{ type: MetadataType; Scheme: Array<{ scheme: string }> }>;
  Feature: Array<{ type: FeatureType; key: string }>;
}

export interface MediaProviderResponse {
  MediaProvider: MediaProvider;
}

// -----------------------------------------------------------------------------
// Metadata items
// -----------------------------------------------------------------------------

export type MetadataTypeString = 'show' | 'season' | 'episode';

/** A tag-style entry: genre, network, studio... */
export interface Tag {
  tag: string;
}

/** Cast or crew member. */
export interface Person {
  tag: string; // the person's name
  role?: string; // character name, or job for crew
  thumb?: string;
  order?: number;
}

export interface Image {
  type: 'coverPoster' | 'background' | 'backgroundSquare' | 'clearLogo' | 'snapshot';
  url: string;
  alt?: string;
}

/** External id, e.g. { id: "imdb://tt0303461" }. */
export interface Guid {
  id: string;
}

/** One available episode ordering, offered to Plex on a show. */
export interface SeasonType {
  id: string; // passed back to us as ?episodeOrder=
  source: string;
  tag: string;
  title: string; // shown in Plex's UI
}

/** Credits shared by shows and episodes. */
interface Credits {
  Role?: Person[];
  Director?: Person[];
  Writer?: Person[];
  Producer?: Person[];
}

/** Fields every item has. */
interface ItemBase {
  type: MetadataTypeString;
  ratingKey: string;
  key: string;
  guid: string;
  title: string;
  originallyAvailableAt: string; // YYYY-MM-DD, or '' if unknown
  originalTitle?: string;
  year?: number;
  summary?: string;
  thumb?: string;
  art?: string;
  contentRating?: string;
  Image?: Image[];
  Guid?: Guid[];
}

/** A season's or episode's link to its parent. */
interface ParentLink {
  index: number;
  parentRatingKey: string;
  parentKey: string;
  parentGuid: string;
  parentType: string;
  parentTitle: string;
  parentThumb?: string;
}

export interface ShowMetadata extends ItemBase, Credits {
  type: 'show';
  duration?: number; // milliseconds
  studio?: string;
  Genre?: Tag[];
  Network?: Tag[];
  Studio?: Tag[];
  SeasonType?: SeasonType[];
  Children?: Children;
}

export interface SeasonMetadata extends ItemBase, ParentLink {
  type: 'season';
  Children?: Children;
}

export interface EpisodeMetadata extends ItemBase, ParentLink, Credits {
  type: 'episode';
  duration?: number; // milliseconds
  parentIndex: number; // season number
  grandparentRatingKey: string;
  grandparentKey: string;
  grandparentGuid: string;
  grandparentType: string;
  grandparentTitle: string;
  grandparentThumb?: string;
}

export type Metadata = ShowMetadata | SeasonMetadata | EpisodeMetadata;

/** Child items embedded in a show (its seasons) or season (its episodes). */
export interface Children {
  size: number;
  Metadata: Metadata[];
}

/** Wrapper for every metadata/match response. */
export interface MetadataResponse {
  MediaContainer: {
    offset: number;
    totalSize: number;
    identifier: string;
    size: number;
    Metadata: Metadata[];
  };
}
