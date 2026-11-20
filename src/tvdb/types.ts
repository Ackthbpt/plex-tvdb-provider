/**
 * The subset of TheTVDB v4 response shapes this provider uses.
 * Field names come from TVDB's official OpenAPI spec:
 * https://github.com/thetvdb/v4-api/blob/main/docs/swagger.yml
 *
 * Almost everything is optional because TVDB records are community-edited
 * and any field can be missing or null.
 */

export interface TvdbEnvelope<T> {
  status?: string;
  data: T;
  links?: TvdbLinks;
}

export interface TvdbLinks {
  prev?: string | null;
  self?: string | null;
  next?: string | null;
  total_items?: number;
  page_size?: number;
}

export interface TvdbTranslation {
  language?: string;
  name?: string;
  overview?: string;
  tagline?: string;
  isPrimary?: boolean;
  isAlias?: boolean;
}

export interface TvdbTranslationExtended {
  nameTranslations?: TvdbTranslation[];
  overviewTranslations?: TvdbTranslation[];
  alias?: string[];
}

export interface TvdbRemoteId {
  id?: string;
  type?: number;
  sourceName?: string;
}

export interface TvdbSeasonType {
  id?: number;
  name?: string;
  /** "official" | "dvd" | "absolute" | "alternate" | "regional" | "altdvd" | "alttwo" */
  type?: string;
  alternateName?: string | null;
}

export interface TvdbSeason {
  id: number;
  seriesId?: number;
  number: number;
  name?: string | null;
  image?: string | null;
  year?: string | null;
  type?: TvdbSeasonType;
}

export interface TvdbSeasonExtended extends TvdbSeason {
  translations?: TvdbTranslation[];
  episodes?: TvdbEpisode[];
}

export interface TvdbEpisode {
  id: number;
  seriesId?: number;
  name?: string | null;
  overview?: string | null;
  aired?: string | null;
  runtime?: number | null;
  seasonNumber: number;
  number: number;
  absoluteNumber?: number | null;
  image?: string | null;
  year?: string | null;
  finaleType?: string | null;
}

export interface TvdbCharacter {
  id?: number;
  name?: string | null; // character name
  personName?: string | null;
  peopleType?: string | null; // "Actor", "Director", "Writer", "Guest Star", ...
  image?: string | null; // character image
  personImgURL?: string | null;
  sort?: number | null;
  isFeatured?: boolean;
}

export interface TvdbEpisodeExtended extends TvdbEpisode {
  characters?: TvdbCharacter[];
  remoteIds?: TvdbRemoteId[];
  translations?: TvdbTranslationExtended;
  contentRatings?: TvdbContentRating[];
  productionCode?: string | null;
}

export interface TvdbArtwork {
  id?: number;
  image?: string;
  thumbnail?: string;
  language?: string | null;
  type?: number;
  score?: number;
  seasonId?: number | null;
}

export interface TvdbArtworkType {
  id: number;
  name?: string;
  slug?: string;
  recordType?: string; // "series", "season", "episode", ...
}

export interface TvdbContentRating {
  name?: string;
  country?: string; // 3-letter, e.g. "usa"
  contentType?: string;
}

export interface TvdbCompany {
  id?: number;
  name?: string;
  companyType?: { companyTypeId?: number; companyTypeName?: string };
}

export interface TvdbSeriesExtended {
  id: number;
  name: string;
  slug?: string;
  image?: string | null;
  overview?: string | null;
  firstAired?: string | null;
  lastAired?: string | null;
  year?: string | null;
  averageRuntime?: number | null;
  originalLanguage?: string | null;
  originalCountry?: string | null;
  defaultSeasonType?: number;
  status?: { name?: string };
  genres?: Array<{ id?: number; name?: string }>;
  originalNetwork?: TvdbCompany | null;
  latestNetwork?: TvdbCompany | null;
  companies?: TvdbCompany[];
  contentRatings?: TvdbContentRating[];
  remoteIds?: TvdbRemoteId[];
  characters?: TvdbCharacter[];
  artworks?: TvdbArtwork[];
  seasons?: TvdbSeason[];
  seasonTypes?: TvdbSeasonType[];
  translations?: TvdbTranslationExtended;
}

export interface TvdbSearchResult {
  id?: string; // e.g. "series-81189"
  tvdb_id?: string; // e.g. "81189"
  name?: string;
  year?: string;
  first_air_time?: string;
  image_url?: string;
  thumbnail?: string;
  overview?: string;
  type?: string;
  primary_language?: string;
  translations?: Record<string, string>;
  overviews?: Record<string, string>;
}

export interface TvdbRemoteIdResult {
  series?: { id: number; name?: string };
}
