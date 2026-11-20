/**
 * A fake TVDB with one small show, shaped like real v4 responses.
 * Episode ids are stable across orderings (as on TVDB); only positions change.
 */
import { TvdbApi, TvdbNotFoundError } from '../../src/tvdb/TvdbClient';
import { TvdbEpisode, TvdbSeriesExtended } from '../../src/tvdb/types';

export const SERIES_ID = 1000;

const ep = (id: number, s: number, n: number, name: string, aired: string, abs?: number): TvdbEpisode => ({
  id, seriesId: SERIES_ID, seasonNumber: s, number: n, name, aired, runtime: 22,
  absoluteNumber: abs, image: `/banners/episodes/${id}.jpg`,
});

export const EPISODES: Record<string, TvdbEpisode[]> = {
  official: [
    ep(10, 0, 1, 'Special', '2019-12-25'),
    ep(11, 1, 1, 'Pilot', '2020-01-01', 1),
    ep(12, 1, 2, 'Second', '2020-01-08', 2),
    ep(13, 2, 1, 'Return', '2021-01-01', 3),
  ],
  // DVD release swapped the first two and folded season 2 into season 1.
  dvd: [
    ep(12, 1, 1, 'Second', '2020-01-08'),
    ep(11, 1, 2, 'Pilot', '2020-01-01'),
    ep(13, 1, 3, 'Return', '2021-01-01'),
  ],
  absolute: [
    ep(11, 1, 1, 'Pilot', '2020-01-01', 1),
    ep(12, 1, 2, 'Second', '2020-01-08', 2),
    ep(13, 1, 3, 'Return', '2021-01-01', 3),
  ],
};

export const SERIES: TvdbSeriesExtended = {
  id: SERIES_ID,
  name: 'Test Show',
  image: 'https://artworks.thetvdb.com/banners/posters/default.jpg',
  overview: 'Base overview',
  firstAired: '2020-01-01',
  year: '2020',
  averageRuntime: 22,
  originalLanguage: 'eng',
  defaultSeasonType: 1,
  genres: [{ id: 1, name: 'Comedy' }],
  originalNetwork: { name: 'NBC' },
  latestNetwork: { name: 'Peacock' },
  companies: [{ name: 'Acme Studios', companyType: { companyTypeName: 'Studio' } }],
  contentRatings: [
    { name: 'TV-14', country: 'usa' },
    { name: '15', country: 'gbr' },
  ],
  remoteIds: [
    { id: 'tt1234567', sourceName: 'IMDB', type: 2 },
    { id: '5555', sourceName: 'TheMovieDB.com', type: 12 },
  ],
  characters: [
    { name: 'Lead', personName: 'Alice Actor', peopleType: 'Actor', sort: 1, personImgURL: '/people/1.jpg' },
    { name: 'Sidekick', personName: 'Bob Actor', peopleType: 'Actor', sort: 2 },
    { personName: 'Dee Director', peopleType: 'Director' },
    { personName: 'Pat Producer', peopleType: 'Executive Producer' },
  ],
  artworks: [
    { image: 'https://a/poster-eng.jpg', type: 2, language: 'eng', score: 10 },
    { image: 'https://a/poster-deu.jpg', type: 2, language: 'deu', score: 99 },
    { image: 'https://a/bg.jpg', type: 3, language: null, score: 5 },
    { image: 'https://a/logo.png', type: 23, language: 'eng', score: 1 },
    { image: 'https://a/s1-poster.jpg', type: 7, language: 'eng', score: 1, seasonId: 501 },
  ],
  seasonTypes: [
    { id: 1, type: 'official', name: 'Aired Order', alternateName: 'Aired Order' }, // real TVDB does this (seen on Firefly)
    { id: 2, type: 'dvd', name: 'DVD Order' },
    { id: 3, type: 'absolute', name: 'Absolute Order' },
    { id: 4, type: 'alternate', name: 'Alternate Order', alternateName: 'Netflix' },
  ],
  seasons: [
    { id: 500, number: 0, type: { type: 'official' } },
    { id: 501, number: 1, type: { type: 'official' } },
    { id: 502, number: 2, type: { type: 'official' } },
    { id: 503, number: 3, type: { type: 'official' }, name: 'Upcoming' }, // announced, no episodes yet
    { id: 510, number: 1, type: { type: 'dvd' }, name: 'DVD Volume 1' },
  ],
  translations: {
    nameTranslations: [
      { language: 'eng', name: 'Test Show' },
      { language: 'deu', name: 'Testsendung' },
    ],
    overviewTranslations: [
      { language: 'eng', overview: 'English overview' },
      { language: 'deu', overview: 'Deutsche Beschreibung' },
    ],
  },
};

export function makeFakeTvdb(overrides: Partial<TvdbApi> = {}): TvdbApi & { calls: string[] } {
  const calls: string[] = [];
  const api: TvdbApi = {
    async searchSeries(query, year) {
      calls.push(`search:${query}:${year ?? ''}`);
      return query.toLowerCase().includes('test show')
        ? [{ tvdb_id: String(SERIES_ID), name: 'Test Show', year: '2020' }, { tvdb_id: '2000', name: 'Test Show (UK)', year: '2021' }]
        : [];
    },
    async findSeriesByRemoteId(remoteId) {
      calls.push(`remote:${remoteId}`);
      return remoteId === 'tt1234567' ? SERIES_ID : undefined;
    },
    async getSeriesExtended(id) {
      calls.push(`series:${id}`);
      if (id !== SERIES_ID) throw new TvdbNotFoundError(`/series/${id}/extended`);
      return SERIES;
    },
    async getSeriesEpisodes(id, order, lang) {
      calls.push(`episodes:${id}:${order}:${lang ?? ''}`);
      return EPISODES[order] ?? [];
    },
    async getEpisodeExtended(id) {
      calls.push(`episode:${id}`);
      const base = Object.values(EPISODES).flat().find((e) => e.id === id)!;
      return {
        ...base,
        remoteIds: [{ id: `tt9${id}`, sourceName: 'IMDB' }],
        characters: [
          { personName: 'Ep Director', peopleType: 'Director' },
          { personName: 'Ep Writer', peopleType: 'Writer' },
          { name: 'Villain', personName: 'Guest Person', peopleType: 'Guest Star' },
        ],
        translations: {
          nameTranslations: [{ language: 'deu', name: `DE ${base.name}` }],
          overviewTranslations: [{ language: 'eng', overview: `Overview of ${base.name}` }],
        },
      };
    },
    async getSeasonExtended(id) {
      calls.push(`season:${id}`);
      return { id, number: 1, translations: [{ language: 'eng', overview: `Season ${id} overview` }] };
    },
    async getArtworkTypes() {
      return [
        { id: 2, name: 'Poster', recordType: 'series' },
        { id: 3, name: 'Background', recordType: 'series' },
        { id: 23, name: 'ClearLogo', recordType: 'series' },
        { id: 7, name: 'Poster', recordType: 'season' },
      ];
    },
    ...overrides,
  };
  return Object.assign(api, { calls });
}
