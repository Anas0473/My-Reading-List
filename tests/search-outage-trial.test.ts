import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GET } from '../src/pages/api/search-books.json.ts';

test('after an outage, a trial search every 15 seconds restores Open Library early', async () => {
  const originalFetch = globalThis.fetch;
  const originalNow = Date.now;
  let clockOffset = 0;
  Date.now = () => originalNow() + clockOffset;
  let openLibraryUp = false;
  let languageScanUp = true;
  let openLibraryRequests = 0;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.hostname === 'archive.org') {
      return Response.json({ response: { numFound: 1, docs: [{ identifier: 'ia', title: 'Archive book' }] } });
    }
    openLibraryRequests++;
    if (!openLibraryUp) return new Response('', { status: 503 });
    if (url.pathname === '/search.json' && url.searchParams.get('limit') === '1000') {
      return languageScanUp
        ? Response.json({ numFound: 2, docs: [{ key: '/works/OL1W', language: ['eng', 'fre'] }] })
        : new Response('', { status: 503 });
    }
    if (url.pathname === '/search.json') {
      return Response.json({ numFound: 1, docs: [{ key: '/works/OL1W', title: 'Book', language: ['eng'], cover_i: 1 }] });
    }
    return new Response('', { status: 404 });
  };
  const search = async (q: string) => (await GET({
    url: new URL(`http://localhost/api/search-books.json?q=${q}&discover_languages=1`),
  } as any)).json();

  try {
    assert.equal((await search('a')).searchProvider, 'internet-archive');

    openLibraryUp = true;
    const before = openLibraryRequests;
    clockOffset += 5_000;
    assert.equal((await search('b')).searchProvider, 'internet-archive', 'no trial within 15 seconds');
    assert.equal(openLibraryRequests, before);

    clockOffset += 11_000;
    const trial = await search('c');
    assert.equal(trial.searchProvider, undefined, 'the trial search uses Open Library');
    assert.deepEqual(trial.languages, ['eng', 'fre']);

    const next = await search('d');
    assert.equal(next.searchProvider, undefined, 'a successful trial ends the outage at once');

    languageScanUp = false;
    const partial = await search('e');
    assert.equal(partial.searchProvider, undefined, 'a failed language scan keeps the results');
    assert.deepEqual(partial.languages, ['eng']);
    assert.equal((await search('f')).searchProvider, undefined, 'and does not start an outage');
  } finally {
    globalThis.fetch = originalFetch;
    Date.now = originalNow;
  }
});

test('a slow language scan does not hold up search results', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === '/search.json' && url.searchParams.get('limit') === '1000') {
      await new Promise((resolve) => setTimeout(resolve, 5000));
      return Response.json({ numFound: 1, docs: [{ key: '/works/OL9W', language: ['eng', 'ger'] }] });
    }
    if (url.pathname === '/search.json') {
      return Response.json({ numFound: 1, docs: [{ key: '/works/OL9W', title: 'Slow scan', language: ['eng'], cover_i: 1 }] });
    }
    return new Response('', { status: 404 });
  };
  try {
    const started = Date.now();
    const data = await (await GET({
      url: new URL('http://localhost/api/search-books.json?q=slowscan&discover_languages=1'),
    } as any)).json();
    const elapsed = Date.now() - started;
    assert.equal(data.books[0].title, 'Slow scan');
    assert.deepEqual(data.languages, ['eng'], 'the menu falls back to the languages shown');
    assert.ok(elapsed < 4000, `answered in ${elapsed}ms, before the 5s scan finished`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
