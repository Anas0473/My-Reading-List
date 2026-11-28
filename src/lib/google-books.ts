// Google Books is the first fallback when Open Library search is unavailable. It needs an API
// key: unauthenticated requests have a daily quota of zero. Without GOOGLE_BOOKS_API_KEY the
// fallback is skipped and search goes straight to Internet Archive.
// Key: Google Cloud console > APIs & Services > enable "Books API" > Credentials > API key.

import { sharedCacheGet, sharedCacheSet } from './shared-cache.ts';

const MAX_RESULTS = 40; // Google's per-request maximum.
const TIMEOUT_MS = 6000;
const CACHE_MS = 10 * 60 * 1000;
const cache = new Map<string, { expiresAt: number; data: any }>();

export function googleBooksApiKey() {
  return (typeof process !== 'undefined' && process.env?.GOOGLE_BOOKS_API_KEY?.trim())
    || (import.meta as any).env?.GOOGLE_BOOKS_API_KEY
    || '';
}

// Open Library uses MARC (ISO 639-2/B) codes; Google uses ISO 639-1.
const MARC_TO_ISO1: Record<string, string> = {
  eng: 'en', fre: 'fr', ger: 'de', spa: 'es', ita: 'it', por: 'pt', dut: 'nl', rus: 'ru',
  jpn: 'ja', chi: 'zh', kor: 'ko', ara: 'ar', heb: 'he', hin: 'hi', pol: 'pl', tur: 'tr',
  swe: 'sv', dan: 'da', nor: 'no', fin: 'fi', gre: 'el', cze: 'cs', hun: 'hu', rum: 'ro',
  ukr: 'uk', per: 'fa', urd: 'ur', ben: 'bn', ind: 'id', vie: 'vi', tha: 'th', cat: 'ca',
  hrv: 'hr', srp: 'sr', bul: 'bg', slo: 'sk', lit: 'lt', lav: 'lv', est: 'et', ice: 'is',
  wel: 'cy', gle: 'ga', may: 'ms', tam: 'ta', tel: 'te', mar: 'mr', lat: 'la',
};
const ISO1_TO_MARC = Object.fromEntries(Object.entries(MARC_TO_ISO1).map(([marc, iso]) => [iso, marc]));

export const toGoogleLanguage = (code: string) => MARC_TO_ISO1[code] || '';
export const fromGoogleLanguage = (code: string) => ISO1_TO_MARC[String(code || '').toLowerCase()] || '';

const escapeTerm = (value: string) => value.trim().replace(/["\\]/g, '');

export function googleBooksQuery({ query, authorOnly, isIsbnSearch, normalizedIsbn }: {
  query: string;
  authorOnly: boolean;
  isIsbnSearch: boolean;
  normalizedIsbn: string;
}) {
  if (isIsbnSearch) return `isbn:${normalizedIsbn}`;
  if (authorOnly) return `inauthor:"${escapeTerm(query)}"`;
  return escapeTerm(query);
}

const httpsImage = (url?: string) => (url ? url.replace(/^http:\/\//i, 'https://').replace(/&edge=curl/g, '') : null);

export function mapGoogleVolume(item: any) {
  const info = item?.volumeInfo || {};
  const identifiers: any[] = Array.isArray(info.industryIdentifiers) ? info.industryIdentifiers : [];
  const isbn = identifiers.find((entry) => entry?.type === 'ISBN_13')?.identifier
    || identifiers.find((entry) => entry?.type === 'ISBN_10')?.identifier
    || null;
  const language = fromGoogleLanguage(info.language);
  const cover = httpsImage(info.imageLinks?.thumbnail || info.imageLinks?.smallThumbnail);
  return {
    key: `google:${item.id}`,
    workKey: null,
    provider: 'google-books',
    editionUrl: httpsImage(info.canonicalVolumeLink || info.infoLink) || `https://books.google.com/books?id=${encodeURIComponent(item.id)}`,
    editionHeroImage: cover,
    title: info.title || 'Untitled',
    subtitle: info.subtitle || null,
    author: Array.isArray(info.authors) && info.authors.length ? info.authors.join(', ') : 'Unknown Author',
    publisher: info.publisher || null,
    authorKeys: [],
    editionKeys: [],
    editionCount: 0,
    editionLanguage: language || null,
    languages: language ? [language] : [],
    pubDate: info.publishedDate ? String(info.publishedDate).slice(0, 4) : 'Unknown',
    isbn,
    heroImage: cover,
  };
}

export async function fetchGoogleBooksFallback({
  query, authorOnly, isIsbnSearch, normalizedIsbn, languages, sort, page, limit,
}: {
  query: string;
  authorOnly: boolean;
  isIsbnSearch: boolean;
  normalizedIsbn: string;
  languages: string[];
  sort: string;
  page: number;
  limit: number;
}) {
  const key = googleBooksApiKey();
  if (!key) return null;
  // Google returns at most 40 volumes per request, so larger pages take two requests.
  const startIndex = (page - 1) * limit;
  const baseParams = new URLSearchParams({
    q: googleBooksQuery({ query, authorOnly, isIsbnSearch, normalizedIsbn }),
    printType: 'books',
    fields: 'totalItems,items(id,volumeInfo(title,subtitle,authors,publisher,publishedDate,industryIdentifiers,language,imageLinks,infoLink,canonicalVolumeLink))',
    key,
  });
  // Google accepts one language restriction; other selected languages are filtered locally.
  const googleLanguage = languages.length === 1 ? toGoogleLanguage(languages[0]) : '';
  if (googleLanguage) baseParams.set('langRestrict', googleLanguage);
  if (sort === 'year-desc') baseParams.set('orderBy', 'newest');

  const readChunk = async (chunkStart: number, chunkSize: number) => {
    const params = new URLSearchParams(baseParams);
    params.set('startIndex', String(chunkStart));
    params.set('maxResults', String(chunkSize));
    const cacheKey = params.toString();
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.data;
    // The key is part of the request, never of the stored cache key.
    const sharedKey = `google:${cacheKey.replace(/(^|&)key=[^&]*/, '')}`;
    const shared = await sharedCacheGet<any>(sharedKey);
    if (shared) {
      cache.set(cacheKey, { expiresAt: Date.now() + CACHE_MS, data: shared });
      return shared;
    }
    const response = await fetch(`https://www.googleapis.com/books/v1/volumes?${params}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Google Books returned ${response.status}`);
    const chunk = await response.json();
    if (!chunk || typeof chunk !== 'object') throw new Error('Google Books returned invalid results.');
    if (cache.size >= 200) cache.delete(cache.keys().next().value!);
    cache.set(cacheKey, { expiresAt: Date.now() + CACHE_MS, data: chunk });
    // Shared for a day: the free quota is about 1,000 requests a day per key.
    await sharedCacheSet(sharedKey, chunk, 24 * 60 * 60 * 1000);
    return chunk;
  };

  let data: { totalItems: number; items: any[] };
  try {
    const chunks = [];
    for (let offset = 0; offset < limit; offset += MAX_RESULTS) {
      const chunk = await readChunk(startIndex + offset, Math.min(MAX_RESULTS, limit - offset));
      chunks.push(chunk);
      if (!Array.isArray(chunk.items) || chunk.items.length < Math.min(MAX_RESULTS, limit - offset)) break;
    }
    data = {
      totalItems: Number(chunks[0]?.totalItems) || 0,
      items: chunks.flatMap((chunk) => (Array.isArray(chunk.items) ? chunk.items : [])),
    };
  } catch (error) {
    console.warn('Google Books fallback failed:', error);
    return null;
  }

  let books = data.items
    .filter((item: any) => item?.id && item?.volumeInfo?.title)
    .map(mapGoogleVolume);
  if (languages.length > 0) {
    books = books.filter((book: any) => !book.editionLanguage || languages.includes(book.editionLanguage));
  }
  if (sort.startsWith('title')) {
    books.sort((first: any, second: any) => {
      const comparison = String(first.title).localeCompare(String(second.title), undefined, {
        numeric: true, sensitivity: 'base',
      });
      return sort === 'title-desc' ? -comparison : comparison;
    });
  } else if (sort === 'year-asc') {
    books.sort((first: any, second: any) => (Number(first.pubDate) || 0) - (Number(second.pubDate) || 0));
  }
  // Google's totalItems is an estimate and often far above what it will page through.
  const totalResults = Math.min(Number(data.totalItems) || 0, startIndex + books.length + (books.length >= limit ? limit : 0));
  if (books.length === 0 && page === 1) return null;
  const foundLanguages = Array.from(new Set(books.flatMap((book: any) => book.languages))) as string[];
  languages.forEach((code) => { if (!foundLanguages.includes(code)) foundLanguages.push(code); });
  return {
    books: books.slice(0, limit),
    totalResults,
    page,
    totalPages: Math.ceil(totalResults / limit),
    allResults: false,
    languages: foundLanguages,
    searchProvider: 'google-books',
  };
}
