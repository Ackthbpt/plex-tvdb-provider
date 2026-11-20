import { Throttle } from '../src/util/throttle';
import { parseKey, episodeKey } from '../src/ids';
import { plexLangToTvdb, plexCountryToTvdb } from '../src/util/lang';
import { imageUrl } from '../src/mapper';

test('throttle never exceeds maxConcurrent', async () => {
  const t = new Throttle(2, 0);
  let active = 0, peak = 0;
  const job = () => t.run(async () => {
    active++; peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 5));
    active--;
  });
  await Promise.all(Array.from({ length: 10 }, job));
  expect(peak).toBe(2);
});

test('ratingKey round trip', () => {
  expect(parseKey(episodeKey(81189, 'dvd', 2, 13))).toEqual({ type: 'episode', seriesId: 81189, order: 'dvd', season: 2, episode: 13 });
  expect(parseKey('tvdb-show-x')).toBeNull();
});

test('language and country mapping', () => {
  expect(plexLangToTvdb('en-US', 'eng')).toBe('eng');
  expect(plexLangToTvdb('pt-BR', 'eng')).toBe('por');
  expect(plexLangToTvdb('xx-YY', 'eng')).toBe('eng');
  expect(plexLangToTvdb(undefined, 'deu')).toBe('deu');
  expect(plexCountryToTvdb('gb')).toBe('gbr');
});

test('image URL normalisation', () => {
  expect(imageUrl('https://x/y.jpg')).toBe('https://x/y.jpg');
  expect(imageUrl('/banners/a.jpg')).toBe('https://artworks.thetvdb.com/banners/a.jpg');
  expect(imageUrl('posters/a.jpg')).toBe('https://artworks.thetvdb.com/banners/posters/a.jpg');
  expect(imageUrl(null)).toBeUndefined();
});
