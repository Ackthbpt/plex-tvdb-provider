import request from 'supertest';
import { createApp } from '../src/app';
import { ProviderService } from '../src/service';
import { makeFakeTvdb, SERIES_ID } from './fixtures/fakeTvdb';

const app = createApp(new ProviderService(makeFakeTvdb()));

test('GET /tv returns the provider definition', async () => {
  const res = await request(app).get('/tv');
  expect(res.status).toBe(200);
  expect(res.body.MediaProvider.identifier).toBe('tv.plex.agents.custom.ackthbpt.tvdb');
  expect(res.body.MediaProvider.Types.map((t: { type: number }) => t.type)).toEqual([2, 3, 4]);
});

test('POST match (JSON body)', async () => {
  const res = await request(app).post('/tv/library/metadata/matches')
    .send({ type: 4, grandparentTitle: 'Test Show', parentIndex: 1, index: 2, episodeOrder: 'tvdbDvd' });
  expect(res.status).toBe(200);
  expect(res.body.MediaContainer.Metadata[0].title).toBe('Pilot');
});

test('POST match with bad body -> 400', async () => {
  const res = await request(app).post('/tv/library/metadata/matches').send({ type: 4, grandparentTitle: 'x' });
  expect(res.status).toBe(400);
});

test('GET children honours paging headers', async () => {
  const res = await request(app).get(`/tv/library/metadata/tvdb-season-${SERIES_ID}-dvd-1/children`)
    .set('X-Plex-Container-Size', '1').set('X-Plex-Container-Start', '3');
  expect(res.status).toBe(200);
  expect(res.body.MediaContainer).toMatchObject({ offset: 2, size: 1, totalSize: 3 });
});

test('episodeOrdering query alias selects the ordering', async () => {
  const res = await request(app).get(`/tv/library/metadata/tvdb-show-${SERIES_ID}/children?episodeOrdering=tvdbDvd`);
  expect(res.body.MediaContainer.Metadata.map((s: { ratingKey: string }) => s.ratingKey)).toEqual([`tvdb-season-${SERIES_ID}-dvd-1`]);
});

test('unknown ratingKey -> 404', async () => {
  expect((await request(app).get('/tv/library/metadata/nope')).status).toBe(404);
});

test('unknown series on TVDB -> 404', async () => {
  expect((await request(app).get('/tv/library/metadata/tvdb-show-42')).status).toBe(404);
});

test('language via query param', async () => {
  const res = await request(app).get(`/tv/library/metadata/tvdb-show-${SERIES_ID}?X-Plex-Language=de-DE`);
  expect(res.body.MediaContainer.Metadata[0].title).toBe('Testsendung');
});
