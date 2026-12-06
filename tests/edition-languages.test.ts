import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POST } from '../src/pages/api/edition-languages.json.ts';

function lookup(editionKeys: unknown) {
  return POST({
    request: new Request('http://localhost/api/edition-languages.json', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ editionKeys }),
    }),
  } as Parameters<typeof POST>[0]);
}

test('edition lookup normalizes IDs and caches the language and both recorded ISBNs', async () => {
  const originalFetch = globalThis.fetch;
  const requests: string[] = [];
  globalThis.fetch = async (input) => {
    requests.push(String(input));
    return Response.json({
      languages: [{ key: '/languages/eng' }],
      isbn_13: ['9781398840287'],
      isbn_10: ['1398840289'],
      number_of_pages: 384,
    });
  };
  try {
    const response = await lookup(['/books/ol991001m', 'OL991001M', null, 123, {}, '', 'invalid']);
    assert.equal(response.status, 200);
    const expected = {
      languages: { OL991001M: 'eng' },
      isbns: { OL991001M: ['9781398840287', '1398840289'] },
      pageCounts: { OL991001M: 384 },
      resolved: ['OL991001M'],
    };
    assert.deepEqual(await response.json(), expected);
    assert.deepEqual(requests, ['https://openlibrary.org/books/OL991001M.json']);
    const cached = await lookup(['OL991001M']);
    assert.equal(cached.status, 200);
    assert.deepEqual(await cached.json(), expected);
    assert.equal(requests.length, 1);
    for (const input of [[], null, 'OL991001M']) {
      const empty = await lookup(input);
      assert.deepEqual(await empty.json(), { languages: {}, isbns: {}, pageCounts: {}, resolved: [] });
    }
    assert.equal(requests.length, 1);
    const oversized = await lookup(Array.from({ length: 41 }, (_, index) => `OL${991100 + index}M`));
    assert.equal(oversized.status, 413);
    assert.equal(requests.length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('a lone ISBN-10 is preserved and unlisted ISBNs are distinguished from unresolved editions', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('/OL991002M.json')) return Response.json({ isbn_10: ['080442957X'] });
    if (url.endsWith('/OL991003M.json')) return Response.json({ number_of_pages: -1 });
    return new Response(null, { status: 503 });
  };
  try {
    const response = await lookup(['OL991002M', 'OL991003M', 'OL991004M']);
    const { isbns, pageCounts, resolved } = await response.json();
    assert.deepEqual(isbns, { OL991002M: ['080442957X'] });
    assert.deepEqual(pageCounts, {});
    assert.deepEqual(resolved.sort(), ['OL991002M', 'OL991003M']);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
