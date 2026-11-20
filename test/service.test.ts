import { ProviderService, findByIndex } from '../src/service';
import { makeFakeTvdb, SERIES_ID, EPISODES } from './fixtures/fakeTvdb';
import { EpisodeMetadata, SeasonMetadata, ShowMetadata } from '../src/models/Metadata';

const US = { plexLanguage: 'en-US', plexCountry: 'US' };

describe('match: show', () => {
  test('tvdb:// guid matches exactly without searching', async () => {
    const tvdb = makeFakeTvdb();
    const res = await new ProviderService(tvdb).match({ type: 2, guid: `tvdb://${SERIES_ID}` }, US);
    expect(res.MediaContainer.Metadata[0].ratingKey).toBe(`tvdb-show-${SERIES_ID}`);
    expect(tvdb.calls.some((c) => c.startsWith('search'))).toBe(false);
  });

  test('imdb:// guid resolves through remote-id lookup', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match({ type: 2, guid: 'imdb://tt1234567' }, US);
    expect(res.MediaContainer.size).toBe(1);
  });

  test('title search returns best hit only', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match({ type: 2, title: 'Test Show', year: 2020 }, US);
    expect(res.MediaContainer.size).toBe(1);
    expect(res.MediaContainer.Metadata[0].title).toBe('Test Show');
  });

  test('manual search returns all candidates, lightweight', async () => {
    const tvdb = makeFakeTvdb();
    const res = await new ProviderService(tvdb).match({ type: 2, title: 'Test Show', manual: 1 }, US);
    expect(res.MediaContainer.size).toBe(2);
    expect(tvdb.calls.some((c) => c.startsWith('series:'))).toBe(false); // no detail fetches
  });

  test('no hits -> empty container', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match({ type: 2, title: 'Nope' }, US);
    expect(res.MediaContainer.size).toBe(0);
  });

  test('includeChildren returns seasons in default (aired) order', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match(
      { type: 2, guid: `tvdb://${SERIES_ID}`, includeChildren: 1 }, US);
    const show = res.MediaContainer.Metadata[0] as ShowMetadata;
    expect(show.Children!.Metadata.map((s) => (s as SeasonMetadata).index)).toEqual([0, 1, 2, 3]);
  });
});

describe('match: episode', () => {
  test('aired order S01E02 is "Second"', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match(
      { type: 4, grandparentTitle: 'Test Show', parentIndex: 1, index: 2 }, US);
    expect(res.MediaContainer.Metadata[0].title).toBe('Second');
  });

  test('DVD order S01E02 is "Pilot"', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match(
      { type: 4, grandparentTitle: 'Test Show', parentIndex: 1, index: 2, episodeOrder: 'tvdbDvd' }, US);
    const ep = res.MediaContainer.Metadata[0] as EpisodeMetadata;
    expect(ep.title).toBe('Pilot');
    expect(ep.ratingKey).toBe(`tvdb-episode-${SERIES_ID}-dvd-1-2`);
    expect(ep.parentTitle).toBe('DVD Volume 1');
  });

  test('match by air date', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match(
      { type: 4, grandparentTitle: 'Test Show', date: '2021-01-01' }, US);
    expect(res.MediaContainer.Metadata[0].title).toBe('Return');
  });

  test('missing indexes and date -> BadRequest', async () => {
    await expect(new ProviderService(makeFakeTvdb()).match({ type: 4, grandparentTitle: 'Test Show' }, US))
      .rejects.toThrow(/index/);
  });

  test('unknown ordering (e.g. a TMDB group id) -> no match, per spec', async () => {
    const res = await new ProviderService(makeFakeTvdb()).match(
      { type: 4, grandparentTitle: 'Test Show', parentIndex: 1, index: 1, episodeOrder: 'tmdbAiring' }, US);
    expect(res.MediaContainer.size).toBe(0);
  });
});

describe('findByIndex (absolute fallback)', () => {
  const abs = EPISODES.absolute;
  test('absolute, season 1 exact', () => expect(findByIndex(abs, 'absolute', 1, 3)?.name).toBe('Return'));
  test('absolute, season 0 falls back to episode number', () =>
    expect(findByIndex(abs, 'absolute', 0, 2)?.name).toBe('Second'));
  test('absolute, S03E01 does NOT fall back (avoids wrong-episode matches)', () =>
    expect(findByIndex(abs, 'absolute', 3, 1)).toBeUndefined());
  test('non-absolute never falls back', () =>
    expect(findByIndex(EPISODES.dvd, 'dvd', 0, 1)).toBeUndefined());
});

describe('metadata by ratingKey', () => {
  test('show: full mapping', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-show-${SERIES_ID}`, US);
    const show = res.MediaContainer.Metadata[0] as ShowMetadata;
    expect(show.summary).toBe('English overview');
    expect(show.contentRating).toBe('TV-14');
    expect(show.thumb).toBe('https://a/poster-eng.jpg'); // language beats higher score
    expect(show.Guid!.map((g) => g.id)).toEqual(['tvdb://1000', 'imdb://tt1234567', 'tmdb://5555']);
    expect(show.SeasonType!.map((t) => t.id)).toEqual(['tvdbAiring', 'tvdbDvd', 'tvdbAbsolute', 'tvdbAlternate']);
    expect(show.SeasonType!.map((t) => t.title)).toEqual([
      'TheTVDB (Aired)', 'TheTVDB (DVD)', 'TheTVDB (Absolute)', 'TheTVDB (Netflix)',
    ]);
    expect(show.Role!.map((r) => r.tag)).toEqual(['Alice Actor', 'Bob Actor']);
    expect(show.Network!.map((n) => n.tag)).toEqual(['NBC', 'Peacock']);
    expect(show.duration).toBe(22 * 60 * 1000);
  });

  test('show in German with GB ratings', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-show-${SERIES_ID}`,
      { plexLanguage: 'de-DE', plexCountry: 'GB' });
    const show = res.MediaContainer.Metadata[0] as ShowMetadata;
    expect(show.title).toBe('Testsendung');
    expect(show.originalTitle).toBe('Test Show');
    expect(show.summary).toBe('Deutsche Beschreibung');
    expect(show.contentRating).toBe('gb/15');
    expect(show.thumb).toBe('https://a/poster-deu.jpg');
  });

  test('season includes overview from season record', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-season-${SERIES_ID}-official-1`, US);
    const season = res.MediaContainer.Metadata[0] as SeasonMetadata;
    expect(season.summary).toBe('Season 501 overview');
    expect(season.thumb).toBe('https://a/s1-poster.jpg');
    expect(season.originallyAvailableAt).toBe('2020-01-01');
  });

  test('announced season with no episodes still resolves', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-season-${SERIES_ID}-official-3`, US);
    expect(res.MediaContainer.Metadata[0].title).toBe('Upcoming');
  });

  test('episode includes credits from extended record', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-episode-${SERIES_ID}-official-1-1`, US);
    const ep = res.MediaContainer.Metadata[0] as EpisodeMetadata;
    expect(ep.title).toBe('Pilot');
    expect(ep.summary).toBe('Overview of Pilot');
    expect(ep.Director![0].tag).toBe('Ep Director');
    expect(ep.Writer![0].tag).toBe('Ep Writer');
    expect(ep.Role![0]).toMatchObject({ tag: 'Guest Person', role: 'Villain' });
    expect(ep.thumb).toBe('https://artworks.thetvdb.com/banners/episodes/11.jpg');
    expect(ep.Guid!.map((g) => g.id)).toEqual(['tvdb://11', 'imdb://tt911']);
  });

  test('missing episode -> NotFound', async () => {
    await expect(new ProviderService(makeFakeTvdb()).getMetadata(`tvdb-episode-${SERIES_ID}-official-9-9`, US))
      .rejects.toThrow(/No such episode/);
  });

  test('garbage key -> NotFound', async () => {
    await expect(new ProviderService(makeFakeTvdb()).getMetadata('tmdb-show-1', US)).rejects.toThrow(/Unknown/);
  });
});

describe('children / grandchildren paging', () => {
  test('show children in DVD order', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getChildren(`tvdb-show-${SERIES_ID}`,
      { ...US, episodeOrder: 'tvdbDvd' }, { size: 20, start: 1 });
    expect(res.MediaContainer.Metadata.map((s) => s.ratingKey)).toEqual([`tvdb-season-${SERIES_ID}-dvd-1`]);
  });

  test('season children paged (start is 1-based)', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getChildren(`tvdb-season-${SERIES_ID}-dvd-1`,
      US, { size: 2, start: 2 });
    expect(res.MediaContainer).toMatchObject({ offset: 1, totalSize: 3, size: 2 });
    expect(res.MediaContainer.Metadata.map((e) => e.title)).toEqual(['Pilot', 'Return']);
  });

  test('grandchildren: all episodes, sorted', async () => {
    const res = await new ProviderService(makeFakeTvdb()).getGrandchildren(`tvdb-show-${SERIES_ID}`,
      US, { size: 20, start: 1 });
    expect(res.MediaContainer.Metadata.map((e) => e.title)).toEqual(['Special', 'Pilot', 'Second', 'Return']);
  });
});
