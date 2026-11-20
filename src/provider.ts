/**
 * The provider definition Plex reads from GET /tv.
 */
import { MediaProvider, MediaProviderResponse, MetadataType, FeatureType } from './models/MediaProvider';

/** Must start with "tv.plex.agents.custom." per Plex's spec. */
export const PROVIDER_ID = 'tv.plex.agents.custom.ackthbpt.tvdb';
export const PROVIDER_TITLE = 'TheTVDB (self-hosted)';
export const PROVIDER_VERSION = '0.1.0';
export const BASE_PATH = '/tv';

export const PATHS = {
  METADATA: '/library/metadata',
  MATCHES: '/library/metadata/matches',
} as const;

export function getProviderResponse(): MediaProviderResponse {
  const scheme = [{ scheme: PROVIDER_ID }];
  const provider: MediaProvider = {
    identifier: PROVIDER_ID,
    title: PROVIDER_TITLE,
    version: PROVIDER_VERSION,
    Types: [
      { type: MetadataType.SHOW, Scheme: scheme },
      { type: MetadataType.SEASON, Scheme: scheme },
      { type: MetadataType.EPISODE, Scheme: scheme },
    ],
    Feature: [
      { type: FeatureType.METADATA, key: PATHS.METADATA },
      { type: FeatureType.MATCH, key: PATHS.MATCHES },
    ],
  };
  return { MediaProvider: provider };
}
