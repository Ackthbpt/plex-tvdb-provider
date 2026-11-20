/**
 * Live check against the real TVDB API using your .env credentials.
 *
 *   npm run smoke -- "Show Name" [order] [season] [episode]
 *
 * Examples:
 *   npm run smoke -- "Firefly"
 *   npm run smoke -- "Firefly" dvd 1 1
 *
 * Prints the matched show, the orderings TVDB has for it, the season list in
 * the chosen order, and (optionally) one episode. Makes a handful of requests.
 */
import { config, validateConfig } from '../src/config';
import { TvdbClient } from '../src/tvdb/TvdbClient';
import { ProviderService } from '../src/service';
import { ORDERS } from '../src/orders';
import { ShowMetadata } from '../src/models/Metadata';

async function main() {
  validateConfig();
  const [title, order = 'official', season, episode] = process.argv.slice(2);
  if (!title) {
    console.log('Usage: npm run smoke -- "Show Name" [order] [season] [episode]');
    console.log(`Orders: ${ORDERS.map((o) => o.tvdb).join(', ')}`);
    process.exit(1);
  }

  const tvdb = new TvdbClient({ ...config.tvdb });
  const service = new ProviderService(tvdb, config.defaultLanguage);
  const opts = { plexLanguage: 'en-US', plexCountry: 'US', episodeOrder: order };

  const match = await service.match({ type: 2, title }, opts);
  const show = match.MediaContainer.Metadata[0] as ShowMetadata | undefined;
  if (!show) {
    console.log(`No TVDB match for "${title}"`);
    return;
  }
  console.log(`\nShow:      ${show.title} (${show.year}) -> ${show.ratingKey}`);
  console.log(`Guids:     ${show.Guid?.map((g) => g.id).join(', ')}`);
  console.log(`Orderings: ${show.SeasonType?.map((t) => `${t.id} [${t.title}]`).join(', ')}`);
  console.log(`Poster:    ${show.thumb}`);

  const seasons = await service.getChildren(show.ratingKey, opts, { size: 100, start: 1 });
  console.log(`\nSeasons in "${order}" order:`);
  for (const s of seasons.MediaContainer.Metadata) {
    const eps = await service.getChildren(s.ratingKey, opts, { size: 1000, start: 1 });
    console.log(`  ${s.title.padEnd(24)} ${String(eps.MediaContainer.totalSize).padStart(4)} episodes  (${s.ratingKey})`);
  }

  if (season && episode) {
    const ep = await service.match(
      { type: 4, guid: show.Guid?.[0]?.id, grandparentTitle: show.title, parentIndex: +season, index: +episode },
      opts
    );
    const e = ep.MediaContainer.Metadata[0];
    if (!e) {
      console.log(`\nS${season}E${episode} not found in "${order}" order`);
      return;
    }
    const full = await service.getMetadata(e.ratingKey, opts);
    console.log(`\nS${season}E${episode} (${order}):`);
    console.log(JSON.stringify(full.MediaContainer.Metadata[0], null, 2));
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
