import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setSharedCacheStore, sharedCacheGet, sharedCacheSet, type SharedCacheStore } from '../src/lib/shared-cache.ts';

function memoryStore() {
  const rows = new Map<string, { value: unknown; expiresAt: number }>();
  const store: SharedCacheStore = {
    async getMany(keys) {
      return new Map(keys.flatMap((key) => {
        const row = rows.get(key);
        return row && row.expiresAt > Date.now() ? [[key, structuredClone(row.value)] as const] : [];
      }));
    },
    async setMany(entries) {
      entries.forEach(({ key, value, ttlMs }) => rows.set(key, { value: structuredClone(value), expiresAt: Date.now() + ttlMs }));
    },
  };
  return { store, rows };
}

test('shared cache is best effort and skips oversized values', async () => {
  const { store, rows } = memoryStore();
  setSharedCacheStore(store);
  try {
    await sharedCacheSet('small', { a: 1 }, 1000);
    assert.deepEqual(await sharedCacheGet('small'), { a: 1 });
    await sharedCacheSet('huge', 'x'.repeat(300 * 1024), 1000);
    assert.equal(rows.has('huge'), false);

    setSharedCacheStore({
      getMany: async () => { throw new Error('database down'); },
      setMany: async () => { throw new Error('database down'); },
    });
    assert.equal(await sharedCacheGet('small'), undefined, 'failed reads are misses');
    await sharedCacheSet('small', 1, 1000); // Failed writes do not throw.

    setSharedCacheStore(null);
    assert.equal(await sharedCacheGet('small'), undefined, 'no database means no shared cache');
  } finally {
    setSharedCacheStore(undefined);
  }
});

test('trending served from another instance skips Open Library', async () => {
  const { store } = memoryStore();
  setSharedCacheStore(store);
  const originalFetch = globalThis.fetch;
  let openLibraryRequests = 0;
  globalThis.fetch = async () => {
    openLibraryRequests++;
    return new Response('', { status: 503 });
  };
  try {
    await sharedCacheSet('ol:trending:monthly', [{ key: '/works/OL1W', title: 'Shared' }], 60_000);
    const { GET } = await import('../src/pages/api/trending-books.json.ts');
    const response = await GET({ url: new URL('http://localhost/api/trending-books.json?period=monthly') } as any);
    const body = await response.json();
    assert.equal(body.books[0].title, 'Shared');
    assert.equal(openLibraryRequests, 0);
  } finally {
    globalThis.fetch = originalFetch;
    setSharedCacheStore(undefined);
  }
});

test('search shares edition details and Google results without the API key', async () => {
  const { store, rows } = memoryStore();
  setSharedCacheStore(store);
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.GOOGLE_BOOKS_API_KEY;
  const originalNow = Date.now;
  let clockOffset = 0;
  Date.now = () => originalNow() + clockOffset;
  let openLibraryUp = true;
  let editionBatches = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') {
      return Response.json({ totalItems: 1, items: [{ id: 'g1', volumeInfo: { title: 'Google book' } }] });
    }
    if (url.hostname === 'archive.org') return Response.json({ response: { numFound: 0, docs: [] } });
    if (!openLibraryUp) return new Response('', { status: 503 });
    if (url.pathname === '/api/books') {
      editionBatches++;
      return Response.json({ 'OLID:OL7M': { details: { key: '/books/OL7M', title: 'Edition title', covers: [55] } } });
    }
    return Response.json({
      numFound: 1,
      docs: [{ key: '/works/OL7W', title: 'Work title', edition_key: ['OL8M'], cover_edition_key: 'OL7M', cover_i: 9 }],
    });
  };
  try {
    const { GET } = await import('../src/pages/api/search-books.json.ts');
    const search = async (q: string) =>
      (await GET({ url: new URL(`http://localhost/api/search-books.json?q=${q}`) } as any)).json();

    const first = await search('shared');
    assert.equal(first.books[0].editionKey, '/books/OL7M', 'the cover edition is the default');
    assert.equal(first.books[0].heroImage, 'https://covers.openlibrary.org/b/id/55-M.jpg');
    assert.equal(editionBatches, 1);
    assert.ok(rows.has('ol:edition:OL7M'), 'edition details are shared');
    assert.ok([...rows.keys()].some((key) => key.startsWith('ol:search:')), 'search responses are shared');

    process.env.GOOGLE_BOOKS_API_KEY = 'secret-key';
    openLibraryUp = false;
    clockOffset += 61_000;
    const fallback = await search('google-shared');
    assert.equal(fallback.searchProvider, 'google-books');
    const googleKeys = [...rows.keys()].filter((key) => key.startsWith('google:'));
    assert.equal(googleKeys.length, 1);
    assert.ok(!googleKeys[0].includes('secret-key'), 'the API key is never stored');
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    setSharedCacheStore(undefined);
    if (originalKey === undefined) delete process.env.GOOGLE_BOOKS_API_KEY;
    else process.env.GOOGLE_BOOKS_API_KEY = originalKey;
  }
});
