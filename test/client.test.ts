import { TvdbClient, TvdbNotFoundError } from '../src/tvdb/TvdbClient';

type Handler = (url: string, init?: RequestInit) => { status: number; body?: unknown; headers?: Record<string, string> };

/** Build a fake fetch that records calls and answers via `handler`. */
function fakeFetch(handler: Handler) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    const r = handler(url, init);
    return new Response(r.body === undefined ? null : JSON.stringify(r.body), {
      status: r.status,
      headers: { 'content-type': 'application/json', ...(r.headers ?? {}) },
    });
  }) as typeof fetch;
  return { impl, calls };
}

const login = { status: 200, body: { data: { token: 'tok-1' } } };

function client(impl: typeof fetch) {
  return new TvdbClient({
    baseUrl: 'https://api.test/v4', apiKey: 'KEY', pin: 'PIN',
    maxConcurrent: 2, minIntervalMs: 0, fetchImpl: impl, backoffMs: 0,
  });
}

test('logs in once with key + pin and sends bearer token', async () => {
  const { impl, calls } = fakeFetch((url) =>
    url.endsWith('/login') ? login : { status: 200, body: { data: { id: 1, name: 'X' } } });
  const c = client(impl);
  await c.getSeriesExtended(1);
  await c.getEpisodeExtended(2);

  const logins = calls.filter((x) => x.url.endsWith('/login'));
  expect(logins).toHaveLength(1);
  expect(JSON.parse(String(logins[0].init!.body))).toEqual({ apikey: 'KEY', pin: 'PIN' });
  const auth = (calls[1].init!.headers as Record<string, string>).Authorization;
  expect(auth).toBe('Bearer tok-1');
});

test('caches: same request twice = one HTTP call', async () => {
  const { impl, calls } = fakeFetch((url) =>
    url.endsWith('/login') ? login : { status: 200, body: { data: { id: 1, name: 'X' } } });
  const c = client(impl);
  await Promise.all([c.getSeriesExtended(1), c.getSeriesExtended(1)]); // concurrent
  await c.getSeriesExtended(1); // later
  expect(calls.filter((x) => x.url.includes('/series/1/extended'))).toHaveLength(1);
});

test('re-logs in once on 401', async () => {
  let seriesCalls = 0;
  const { impl, calls } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    seriesCalls++;
    return seriesCalls === 1 ? { status: 401 } : { status: 200, body: { data: { id: 1, name: 'X' } } };
  });
  const s = await client(impl).getSeriesExtended(1);
  expect(s.name).toBe('X');
  expect(calls.filter((x) => x.url.endsWith('/login'))).toHaveLength(2);
});

test('retries 429 then succeeds', async () => {
  let n = 0;
  const { impl } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    n++;
    return n < 3 ? { status: 429, headers: { 'retry-after': '0' } } : { status: 200, body: { data: { id: 1, name: 'X' } } };
  });
  await expect(client(impl).getSeriesExtended(1)).resolves.toMatchObject({ name: 'X' });
  expect(n).toBe(3);
});

test('gives up after repeated 500s and does not cache the failure', async () => {
  let fail = true;
  const { impl } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    return fail ? { status: 500 } : { status: 200, body: { data: { id: 1, name: 'X' } } };
  });
  const c = client(impl);
  await expect(c.getSeriesExtended(1)).rejects.toThrow(/HTTP 500/);
  fail = false;
  await expect(c.getSeriesExtended(1)).resolves.toMatchObject({ name: 'X' });
});

test('404 -> TvdbNotFoundError, no retries', async () => {
  let n = 0;
  const { impl } = fakeFetch((url) => (url.endsWith('/login') ? login : (n++, { status: 404 })));
  await expect(client(impl).getSeriesExtended(1)).rejects.toBeInstanceOf(TvdbNotFoundError);
  expect(n).toBe(1);
});

test('bad credentials -> clear login error', async () => {
  const { impl } = fakeFetch(() => ({ status: 401 }));
  await expect(client(impl).getSeriesExtended(1)).rejects.toThrow(/TVDB_API_KEY/);
});

test('episode list: follows pages until links.next is empty', async () => {
  const { impl, calls } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    const page = Number(new URL(url).searchParams.get('page'));
    return {
      status: 200,
      body: {
        data: { episodes: [{ id: page, seasonNumber: 1, number: page + 1 }] },
        links: { next: page < 2 ? 'more' : null },
      },
    };
  });
  const eps = await client(impl).getSeriesEpisodes(7, 'dvd');
  expect(eps.map((e) => e.id)).toEqual([0, 1, 2]);
  expect(calls.filter((c) => c.url.includes('/series/7/episodes/dvd?page='))).toHaveLength(3);
});

test('episode list: translated variant falls back to default when empty', async () => {
  const { impl, calls } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    if (url.includes('/dvd/deu')) return { status: 200, body: { data: { series: {} } } };
    return { status: 200, body: { data: { episodes: [{ id: 1, seasonNumber: 1, number: 1 }] } } };
  });
  const eps = await client(impl).getSeriesEpisodes(7, 'dvd', 'deu');
  expect(eps).toHaveLength(1);
  expect(calls.some((c) => c.url.includes('/series/7/episodes/dvd?page=0'))).toBe(true);
});

test('search retries without year when year filter finds nothing', async () => {
  const { impl } = fakeFetch((url) => {
    if (url.endsWith('/login')) return login;
    const hasYear = new URL(url).searchParams.has('year');
    return { status: 200, body: { data: hasYear ? [] : [{ tvdb_id: '5', name: 'Hit' }] } };
  });
  const res = await client(impl).searchSeries('Hit', 1999);
  expect(res[0].tvdb_id).toBe('5');
});
