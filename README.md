# plex-tvdb-provider

A self-hosted Plex **custom metadata provider** backed by **TheTVDB v4 API**,
so TV libraries can keep TVDB metadata and TVDB episode orderings after Plex
drops built-in TVDB support on December 3, 2026.

- Read-only against TVDB, using **your own** API key + subscriber PIN
  ($12/yr user-supported model, per TVDB's API README).
- Exposes every TVDB ordering a show has (Aired, DVD, Absolute, Alternate,
  Regional, Alt DVD, Alt 2) as Plex `SeasonType`s.
- Polite: caches everything, throttles requests, backs off on 429/5xx.

Requires Plex Media Server **1.43.0+** (custom metadata providers).

## Quick start

```bash
cp .env.example .env      # fill in TVDB_API_KEY and TVDB_PIN
npm install
npm test                  # offline tests, no TVDB calls
npm run smoke -- "Firefly" dvd 1 1   # live check against TVDB
npm run build && npm start
```

Or with Docker:

```bash
cp .env.example .env      # fill it in
docker compose up -d --build
```

The provider URL to give Plex is `http://<host>:3000/tv`.

## Adding it to Plex

Plex documents the provider API (copied into `docs/plex-spec/`), but this repo
has **not** verified the exact PMS settings screens for registering a
provider. Follow Plex's announcement thread / developer docs for the current
steps:

- https://forums.plex.tv/t/announcement-custom-metadata-providers/934384
- https://developer.plex.tv (Metadata Providers section)

In short: register the provider URL in PMS, build an agent from it, and set
your TV library (or individual shows) to use that agent.

## Episode orderings

| Plex SeasonType id | TVDB season type |
|--------------------|------------------|
| `tvdbAiring`       | `official` (Aired) |
| `tvdbDvd`          | `dvd` |
| `tvdbAbsolute`     | `absolute` |
| `tvdbAlternate`    | `alternate` (titled with TVDB's name, e.g. "Netflix") |
| `tvdbRegional`     | `regional` |
| `tvdbAltDvd`       | `altdvd` |
| `tvdbAltTwo`       | `alttwo` |

Only orderings that exist for a given show are offered. With no ordering
requested, the show's TVDB default is used (usually Aired). Plex passes the
selected ordering back as `episodeOrder` (the spec also says
`episodeOrdering` in one place; both are accepted).

**Absolute order:** files named like `Show - 123.mkv` usually arrive as season
1 (or 0), episode 123. For absolute order with season ≤ 1, the provider falls
back to matching on episode number alone. It deliberately does *not* do this
for `S03E05`-style requests, because that would silently pick the wrong
episode when file naming and the selected ordering disagree.

## How it talks to TVDB

| What | Cached for |
|------|-----------|
| Search results / remote-id lookups | 24 h |
| Series record (translations, seasons, artwork, cast) | 12 h |
| Episode lists per ordering + language | 6 h |
| Single episode / season records | 24 h |
| Artwork type list | 7 days |

- At most `TVDB_MAX_CONCURRENT` (default 4) requests in flight, at least
  `TVDB_MIN_INTERVAL_MS` (default 100 ms) between request starts.
- Identical concurrent requests are collapsed into one.
- Retries 429 / 5xx / network errors 3× with exponential backoff, honoring
  `Retry-After`. 404 is never retried. Failures are never cached.
- Login token reused for 25 days (TVDB tokens last 1 month), refreshed on 401.

The cache is in memory, so a restart starts cold.

## ratingKeys

```
tvdb-show-{seriesId}
tvdb-season-{seriesId}-{order}-{season}
tvdb-episode-{seriesId}-{order}-{season}-{episode}
```

The ordering is part of season and episode keys because S02E03 in DVD order is
a different episode than S02E03 in aired order.

## Layout

```
src/
  server.ts        entry point
  app.ts           express app
  routes.ts        HTTP routes (Plex provider API)
  service.ts       match / metadata / children logic
  mapper.ts        TVDB record -> Plex metadata (pure functions)
  orders.ts        TVDB season types <-> Plex SeasonType
  ids.ts           ratingKey / GUID formats
  provider.ts      provider definition (GET /tv)
  tvdb/            TVDB client + response types
  util/            cache, throttle, logger, language mapping
  models/          Plex metadata types (from Plex's spec / example provider)
test/              offline tests with a fake TVDB
scripts/smoke.ts   live check against real TVDB
scripts/raw.ts     print a raw TVDB API response (debugging)
docs/plex-spec/    Plex's provider spec docs
```

## Using it alongside Plex NFO Series

Tested setup: a Metadata Agent with **Plex NFO Series** as primary and this
provider added under it (remember to click **+** when adding it). Plex merges
field by field: anything in the `.nfo` wins, and this provider fills what the
NFO lacks.

**Episode credits need a per-episode refresh.** During a normal scan Plex
takes episodes from the season listing, which deliberately carries no credits
(credits cost one extra TVDB request per episode). Guest stars, directors and
writers from TVDB appear only after refreshing an individual episode. This
was a deliberate choice to keep TVDB request volume low.

**TVDB often has no guest-star character names.** Verified on Firefly: the
`name` field is null for every guest star, on TVDB's site as well as the API.
NFOs written by tinyMediaManager (which pulls from TMDB) usually have them.

## Known gaps / unverified

- Verified live (PMS 1.43.5, Firefly): ordering positions per season type,
  translated episode lists, matching, NFO + provider merging.
- Not yet verified: absolute-numbered (anime) filenames, alternate/regional
  orderings, artwork type matching by name ("Poster", "Background",
  "ClearLogo").
- Ratings (TVDB has no user-rating score in v4), collections, `Similar`, and
  response customization (`includeFields` etc.) are not implemented.

## Notes on the Plex example

The `src/models/` types and `docs/plex-spec/` are taken from Plex's
`plexinc/tmdb-example-provider`, which had no LICENSE file when copied.
Fine for personal use; check with Plex before publishing this repo publicly.
