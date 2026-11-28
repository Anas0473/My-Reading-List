import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/pages/api/search-books.json.ts';
import { mapGoogleVolume, toGoogleLanguage } from '../src/lib/google-books.ts';

const volume = (id: string, title: string, extra: Record<string, unknown> = {}) => ({
  id,
  volumeInfo: {
    title,
    authors: ['Frank Herbert'],
    publisher: 'Ace',
    publishedDate: '1990-09-01',
    language: 'en',
    industryIdentifiers: [{ type: 'ISBN_10', identifier: '0441172717' }, { type: 'ISBN_13', identifier: '9780441172719' }],
    imageLinks: { thumbnail: 'http://books.google.com/books/content?id=x&printsec=frontcover&img=1&zoom=1&edge=curl' },
    canonicalVolumeLink: 'https://books.google.com/books/about/Dune.html?id=x',
    ...extra,
  },
});

test('Google Books volumes map to local-only search books', () => {
  const book = mapGoogleVolume(volume('abc', 'Dune'));
  assert.equal(book.key, 'google:abc');
  assert.equal(book.workKey, null);
  assert.equal(book.provider, 'google-books');
  assert.equal(book.isbn, '9780441172719');
  assert.equal(book.pubDate, '1990');
  assert.deepEqual(book.languages, ['eng']);
  assert.equal(book.heroImage, 'https://books.google.com/books/content?id=x&printsec=frontcover&img=1&zoom=1');
  assert.equal(toGoogleLanguage('fre'), 'fr');
});

test('search falls back to Google Books first, then Internet Archive', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  const originalKey = process.env.GOOGLE_BOOKS_API_KEY;
  let clockOffset = 0;
  Date.now = () => originalNow() + clockOffset;
  let googleMode: 'ok' | 'down' = 'ok';
  const googleRequests: URL[] = [];
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'www.googleapis.com') {
      googleRequests.push(url);
      if (googleMode === 'down') return new Response('', { status: 429 });
      const start = Number(url.searchParams.get('startIndex'));
      const size = Number(url.searchParams.get('maxResults'));
      return Response.json({
        totalItems: 500,
        items: Array.from({ length: size }, (_, index) => volume(`v${start + index}`, `Dune ${start + index}`)),
      });
    }
    if (url.hostname === 'archive.org') {
      return Response.json({ response: { numFound: 1, docs: [{ identifier: 'ia-book', title: 'Archive book' }] } });
    }
    // Open Library is down.
    return new Response('', { status: 503 });
  };
  const search = async (query: string, extra = '') => {
    clockOffset += 61 * 1000; // Move past the outage window so each search tries Open Library.
    const response = await GET({ url: new URL(`http://localhost/api/search-books.json?q=${query}${extra}`) } as any);
    return response.json();
  };

  try {
    process.env.GOOGLE_BOOKS_API_KEY = 'test-key';
    const google = await search('dune', '&limit=24');
    assert.equal(google.searchProvider, 'google-books');
    assert.equal(google.books.length, 24);
    assert.equal(google.books[0].key, 'google:v0');
    assert.equal(googleRequests.at(-1)?.searchParams.get('key'), 'test-key');

    googleRequests.length = 0;
    const large = await search('dune-large', '&limit=60&page=2');
    assert.equal(large.books.length, 60, 'pages over 40 combine two Google requests');
    assert.deepEqual(googleRequests.map((url) => url.searchParams.get('startIndex')), ['60', '100']);
    assert.equal(large.books[0].key, 'google:v60');

    const isbn = await search('9780441172719');
    assert.equal(googleRequests.at(-1)?.searchParams.get('q'), 'isbn:9780441172719');
    assert.equal(isbn.searchProvider, 'google-books');

    await search('dune', '&language=fre');
    assert.equal(googleRequests.at(-1)?.searchParams.get('langRestrict'), 'fr');

    googleRequests.length = 0;
    const readable = await search('dune', '&readable=1');
    assert.equal(readable.searchProvider, 'internet-archive', 'readable searches use the lending library');
    assert.equal(googleRequests.length, 0);

    googleMode = 'down';
    const googleDown = await search('dune-down');
    assert.equal(googleDown.searchProvider, 'internet-archive');

    googleMode = 'ok';
    delete process.env.GOOGLE_BOOKS_API_KEY;
    googleRequests.length = 0;
    const noKey = await search('dune-no-key');
    assert.equal(noKey.searchProvider, 'internet-archive', 'without a key Google is skipped');
    assert.equal(googleRequests.length, 0);
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
    if (originalKey === undefined) delete process.env.GOOGLE_BOOKS_API_KEY;
    else process.env.GOOGLE_BOOKS_API_KEY = originalKey;
  }
});
