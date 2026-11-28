// Browser script for components/BookSearch.astro, moved out of the .astro file unchanged.

import { deduplicateRecommendedBooks, isSameRecommendedBook } from '../lib/book-identity';

import { getGridPageSize, observeGridPageSize, pageForNewSize } from '../lib/responsive-page-size';
import { communityRating, communityRatingLabel, communityRatingText } from '../lib/community-rating';
import { cachedCoverUrl } from '../lib/cover-url';
import { enableCoverFade, skeletonCards } from '../lib/cover-fade';

enableCoverFade();

const searchContainer = document.querySelector('.search-container') as HTMLElement;
const searchInput = document.getElementById('global-book-search') as HTMLInputElement;
const searchInputCompactQuery = window.matchMedia('(max-width: 700px)');
function updateSearchPlaceholder() {
  searchInput.placeholder = searchInputCompactQuery.matches
    ? 'Title, subtitle, author, or ISBN'
    : 'Title, author, or ISBN';
}
updateSearchPlaceholder();
searchInputCompactQuery.addEventListener('change', updateSearchPlaceholder);
const clearSearchButton = document.getElementById('clear-book-search') as HTMLButtonElement;
const resetSearchFiltersButton = document.getElementById('reset-search-filters') as HTMLButtonElement;
const hideAddedToggle = document.getElementById('search-hide-added') as HTMLInputElement;
const readableOnlyToggle = document.getElementById('search-readable-only') as HTMLInputElement;
const searchSortSelect = document.getElementById('search-sort-select') as HTMLSelectElement;
const languagePicker = document.querySelector('.language-picker') as HTMLElement;
const languageButton = document.getElementById('search-language-button') as HTMLButtonElement;
const languageMenu = document.getElementById('search-language-menu') as HTMLElement;
const languageOptions = document.getElementById('search-language-options') as HTMLElement;
const languageNameByCode = new Map<string, string>();
let selectedLanguageCodes: string[] = [];
let languageValueWhenOpened = '';
function updateLanguageButton() {
  const names = selectedLanguageCodes.map((code) => languageNameByCode.get(code) || code.toUpperCase());
  if (languageButton.disabled && names.length === 0) {
    languageButton.textContent = 'Languages';
  } else {
    languageButton.textContent = names.length === 0
      ? 'All languages'
      : names.length <= 2 ? names.join(', ') : `${names.length} languages`;
  }
  languageButton.title = languageButton.disabled ? 'Search first to see the languages found' : names.join(', ');
}
// Acts like the old <select>: value is a comma-separated list of language codes.
const searchLanguageSelect = {
  get value() {
    return selectedLanguageCodes.join(',');
  },
  set value(next: string) {
    selectedLanguageCodes = String(next || '').split(',').filter(Boolean);
    languageOptions.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
      input.checked = selectedLanguageCodes.includes(input.value);
    });
    updateLanguageButton();
  },
  get disabled() {
    return languageButton.disabled;
  },
  set disabled(next: boolean) {
    languageButton.disabled = next;
    if (next) closeLanguageMenu(false);
    updateLanguageButton();
  },
  setOptions(codes: string[], getName: (code: string) => string) {
    languageNameByCode.clear();
    languageOptions.replaceChildren(...codes.map((code) => {
      const name = getName(code);
      languageNameByCode.set(code, name);
      const label = document.createElement('label');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.value = code;
      input.checked = selectedLanguageCodes.includes(code);
      label.append(input, name);
      return label;
    }));
    selectedLanguageCodes = codes.filter((code) => selectedLanguageCodes.includes(code));
    updateLanguageButton();
  },
  clearOptions() {
    languageOptions.replaceChildren();
    languageNameByCode.clear();
    selectedLanguageCodes = [];
  },
};
function closeLanguageMenu(apply = true) {
  if (languageMenu.hidden) return;
  languageMenu.hidden = true;
  languageButton.setAttribute('aria-expanded', 'false');
  if (apply && searchLanguageSelect.value !== languageValueWhenOpened) {
    languagePicker.dispatchEvent(new Event('change'));
  }
}
languageButton.addEventListener('click', () => {
  if (!languageMenu.hidden) {
    closeLanguageMenu();
    return;
  }
  languageValueWhenOpened = searchLanguageSelect.value;
  languageMenu.hidden = false;
  languageButton.setAttribute('aria-expanded', 'true');
});
languageOptions.addEventListener('change', (event) => {
  event.stopPropagation();
  // Keep codes in list order so the button text and request stay stable.
  selectedLanguageCodes = Array.from(languageOptions.querySelectorAll<HTMLInputElement>('input:checked'))
    .map((input) => input.value);
  updateLanguageButton();
});
document.getElementById('search-language-clear')?.addEventListener('click', () => {
  searchLanguageSelect.value = '';
});
document.getElementById('search-language-done')?.addEventListener('click', () => {
  closeLanguageMenu();
  languageButton.focus();
});
document.addEventListener('pointerdown', (event) => {
  if (!languagePicker.contains(event.target as Node)) closeLanguageMenu();
});
languagePicker.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || languageMenu.hidden) return;
  event.stopPropagation();
  closeLanguageMenu();
  languageButton.focus();
});
const resultsContainer = document.getElementById('search-results') as HTMLElement;
const summaryContainer = document.getElementById('search-summary') as HTMLElement;
const paginationContainer = document.getElementById('pagination-controls') as HTMLElement;
const trendingSection = document.getElementById('trending-books') as HTMLElement;
const trendingContainer = document.getElementById('trending-results') as HTMLElement;
const trendingStatus = document.getElementById('trending-status') as HTMLElement;
const discoveryTabs = Array.from(trendingSection.querySelectorAll<HTMLButtonElement>('.discovery-tabs button'));
const trendingTabs = Array.from(trendingSection.querySelectorAll<HTMLButtonElement>('.trending-tabs button'));
const trendingPeriodControls = document.getElementById('trending-period-controls') as HTMLElement;
const trendingShowMoreButton = document.getElementById('trending-show-more') as HTMLButtonElement;
const stacksSection = document.getElementById('book-stacks') as HTMLElement;
const stackContent = document.getElementById('stack-content') as HTMLElement;
const stackContainer = document.getElementById('stack-results') as HTMLElement;
const stackTitle = document.getElementById('stack-title') as HTMLElement;
const stackStatus = document.getElementById('stack-status') as HTMLElement;
const stackRetry = document.getElementById('stack-retry') as HTMLButtonElement;
const stackMore = document.getElementById('stack-show-more') as HTMLButtonElement;
const stackTiles = Array.from(stacksSection.querySelectorAll<HTMLButtonElement>('[data-stack]'));
let selectedStack = '';
let stackBooks: any[] = [];
let stackPage = 0;
let stackHasMore = false;
let stackLoading = false;
let stackReadable = false;
let stackRequestId = 0;
let stackController: AbortController | null = null;
const trendingPeriodLabels: Record<string, string> = { daily: 'today', weekly: 'this week', monthly: 'this month' };
localStorage.removeItem('my-book-library:trending-period');
// Trending always opens on Today.
let trendingPeriod = 'daily';
let trendingBooks: any[] = [];
let trendingLoadedPeriod = '';
let trendingLoadedReadable = false;
const isTrendingLoaded = () =>
  trendingLoadedPeriod === trendingPeriod && trendingLoadedReadable === currentReadableOnly;
let trendingRequestId = 0;
let trendingRenderedKey = '';
let discoveryMode = 'trending';
let recommendedBooks: any[] = [];
let recommendedPartial = false;
let recommendedLoadedSeedKey = '';
let recommendedRequestId = 0;
let recommendedRenderedKey = '';
let recommendedScreens = 1;
// Cards stay on screen after being added, so several books can be added in one go.
// The recommendations refresh the next time the tab is opened.
let recommendedShownKeys = new Set<string>();
// How many screenfuls of trending books are shown; Show more adds one.
let trendingShowMoreScreens = 1;
function handleCoverError(event: Event) {
  const image = event.target;
  if (!(image instanceof HTMLImageElement) || !image.matches('.search-card img')) return;

  const fallback = image.dataset.fallbackImage;
  if (fallback && image.getAttribute('src') !== fallback) {
    delete image.dataset.fallbackImage;
    image.src = fallback;
    return;
  }

  const placeholder = document.createElement('div');
  placeholder.className = 'search-cover-placeholder';
  placeholder.textContent = 'NO IMAGE';
  image.replaceWith(placeholder);
}
resultsContainer.addEventListener('error', handleCoverError, true);
trendingContainer.addEventListener('error', handleCoverError, true);
stackContainer.addEventListener('error', handleCoverError, true);
const libraryBooks = JSON.parse(searchContainer.dataset.libraryBooks || '[]') as any[];

let debounceTimer: NodeJS.Timeout;
let currentQuery = '';
let currentPage = 1;
let currentSort = searchSortSelect.value;
let currentLanguage = '';
let currentHideAdded = false;
let currentReadableOnly = false;
// Guards against an earlier, slower keystroke's search response overwriting a newer one.
let searchRequestId = 0;
let currentAuthorOnly = false;
let currentAuthorKey = '';
let currentAuthorExact = false;
function updateSearchClearButton() {
  clearSearchButton.hidden = searchInput.value.length === 0;
}
function updateSearchResetButton() {
  resetSearchFiltersButton.disabled = !searchInput.value.trim()
    && searchSortSelect.value === 'relevance'
    && !searchLanguageSelect.value
    && !hideAddedToggle.checked
    && !readableOnlyToggle.checked;
}
let pageSizeRefreshTimer: ReturnType<typeof setTimeout>;
let searchLoading = false;
let displayedPageSize = 0;
let keepResultsOnNextSearch = false;
// A scrollbar appearing/disappearing changes the column count without the window changing,
// so only one automatic refresh is allowed per window width to prevent a refresh loop.
let lastAutoRefreshWidth = -1;
let searchPageSize = observeGridPageSize(resultsContainer, (nextPageSize) => {
  searchPageSize = nextPageSize;
  schedulePageSizeRefresh();
  if (trendingSection.hidden) return;
  if (discoveryMode === 'recommended') renderRecommended();
  else if (trendingBooks.length) renderTrending();
});
function schedulePageSizeRefresh() {
  clearTimeout(pageSizeRefreshTimer);
  if (!currentQuery || searchLoading || !displayedPageSize || searchPageSize === displayedPageSize) return;
  if (window.innerWidth === lastAutoRefreshWidth) return;
  // Wait for the resize/zoom to settle so it doesn't fire a search per step.
  pageSizeRefreshTimer = setTimeout(() => {
    if (searchLoading || searchPageSize === displayedPageSize) return;
    lastAutoRefreshWidth = window.innerWidth;
    keepResultsOnNextSearch = true;
    const targetPage = pageForNewSize(currentPage, displayedPageSize, searchPageSize);
    performSearch(currentQuery, targetPage, currentAuthorOnly, currentAuthorKey, currentAuthorExact, currentSort, currentLanguage);
  }, 300);
}
const savedBooksKey = 'my-book-library:books';
const legacySavedBooksKey = 'my-book-library:plan-to-read';
const shelfLabels: Record<string, string> = {
  'Plan to Read': 'Plan to Read',
  Reading: 'Reading',
  Read: 'Read',
};
const MAX_RECOMMENDATION_SEEDS = 30;
const MAX_PRIMARY_RECOMMENDATION_SEEDS = 24;
const MAX_PLANNED_RECOMMENDATION_SEEDS = 6;
const MAX_FAVOURITE_RECOMMENDATION_SEEDS = 12;
function getSavedBooks() {
  try {
    const storedBooks = localStorage.getItem(savedBooksKey);
    if (storedBooks !== null) {
      const savedBooks = JSON.parse(storedBooks);
      return Array.isArray(savedBooks) ? savedBooks : [];
    }

    const legacyBooks = JSON.parse(localStorage.getItem(legacySavedBooksKey) || '[]');
    const savedBooks = Array.isArray(legacyBooks)
      ? legacyBooks.map((book: any) => ({ ...book, status: book.status || 'Plan to Read' }))
      : [];
    localStorage.setItem(savedBooksKey, JSON.stringify(savedBooks));
    localStorage.removeItem(legacySavedBooksKey);
    return savedBooks;
  } catch {
    return [];
  }
}

function isSameBook(first: any, second: any) {
  if (first.editionKey && second.editionKey) {
    const normalizeEditionKey = (value: string) =>
      String(value).match(/OL\d+M/i)?.[0].toUpperCase() || String(value).replace(/^\/+|\/+$/g, '');
    return normalizeEditionKey(first.editionKey) === normalizeEditionKey(second.editionKey);
  }
  if (first.workKey && second.workKey && first.workKey === second.workKey) return true;
  if (first.workKey && first.workKey === second.key) return true;
  if (second.workKey && second.workKey === first.key) return true;
  if (first.key && second.key && first.key === second.key) return true;

  const normalize = (value: string) => String(value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const firstIsbn = normalize(first.isbn);
  const secondIsbn = normalize(second.isbn);

  if (firstIsbn && secondIsbn && firstIsbn === secondIsbn) return true;

  const firstTitle = normalize(first.title);
  const secondTitle = normalize(second.title);
  const firstAuthors = String(first.author || '')
    .split(/,|&|\band\b/i)
    .map(normalize)
    .filter(Boolean);
  const secondAuthors = String(second.author || '')
    .split(/,|&|\band\b/i)
    .map(normalize)
    .filter(Boolean);

  return Boolean(
    firstTitle &&
    firstTitle === secondTitle &&
    firstAuthors.some((author: string) => secondAuthors.includes(author)),
  );
}

function saveBookToShelf(book: any, status: string) {
  const firstEditionKey = Array.isArray(book.editionKeys) ? book.editionKeys[0] : null;
  const selectedEditionKey = book.editionKey || firstEditionKey;
  const selectedEditionId = String(selectedEditionKey || "").match(/OL\d+M/i)?.[0].toUpperCase();
  let savedBook = {
    key: book.key || book.isbn || `${book.title}:${book.author}`,
    workKey: book.workKey,
    editionKey: book.editionKey || (selectedEditionId ? `/books/${selectedEditionId}` : undefined),
    editionUrl: book.editionUrl || (selectedEditionId ? `https://openlibrary.org/books/${selectedEditionId}` : undefined),
    editionHeroImage: book.editionHeroImage || (selectedEditionId
      ? `https://covers.openlibrary.org/b/olid/${selectedEditionId}-M.jpg?default=false`
      : undefined),
    editionLanguage: book.editionLanguage,
    editionCount: book.editionCount || 0,
    title: book.title,
    subtitle: book.subtitle,
    author: book.author,
    publisher: book.publisher,
    pubDate: book.pubDate,
    isbn: book.isbn,
    heroImage: book.heroImage,
    dateAdded: Number(book.dateAdded) || Date.now(),
    status,
  };
  const updatedBooks = getSavedBooks();
  const existingIndex = updatedBooks.findIndex((item: any) => isSameBook(item, savedBook));

  if (existingIndex >= 0) {
    const existingBook = updatedBooks[existingIndex];
    savedBook = {
      ...savedBook,
      ...existingBook,
      editionKey: existingBook.editionKey || savedBook.editionKey,
      editionUrl: existingBook.editionUrl || savedBook.editionUrl,
      editionHeroImage: existingBook.editionHeroImage || savedBook.editionHeroImage,
      publisher: existingBook.publisher || savedBook.publisher,
      dateAdded: existingBook.dateAdded || savedBook.dateAdded,
      status,
    };
    updatedBooks[existingIndex] = savedBook;
  } else {
    updatedBooks.push(savedBook);
  }

  localStorage.setItem(savedBooksKey, JSON.stringify(updatedBooks));
  window.dispatchEvent(new CustomEvent('library:book-shelf-changed', { detail: savedBook }));
  return savedBook;
}

function closeShelfMenus() {
  searchContainer.querySelectorAll<HTMLElement>('.shelf-menu').forEach((menu) => {
    menu.hidden = true;
  });
  searchContainer.querySelectorAll<HTMLButtonElement>('.shelf-toggle').forEach((toggle) => {
    toggle.setAttribute('aria-expanded', 'false');
  });
}

function splitAuthors(author: string) {
  return String(author || 'Unknown Author')
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((name) => name.trim())
    .filter(Boolean);
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;',
  }[character] || character));
}

function renderBookCards(
  container: HTMLElement,
  books: any[],
  { isInternetArchive = false, editionLanguage = '' } = {},
) {
  const savedBooks = getSavedBooks();
  container.innerHTML = books.map((book: any, index: number) => {
    const matchedSavedBook = isInternetArchive ? undefined : savedBooks.find((item: any) => isSameBook(item, book));
    const firstEditionKey = Array.isArray(book.editionKeys) ? book.editionKeys[0] : null;
    const savedEditionKey = matchedSavedBook?.editionKey || book.editionKey || firstEditionKey;
    const savedEditionId = String(savedEditionKey || '').match(/OL\d+M/i)?.[0];
    const coverImage = cachedCoverUrl(matchedSavedBook?.editionHeroImage
      || book.editionHeroImage
      || (savedEditionId
        ? `https://covers.openlibrary.org/b/olid/${savedEditionId}-M.jpg?default=false`
        : null)
      || book.heroImage);
    const editionUrl = matchedSavedBook?.editionUrl
      || book.editionUrl
      || (savedEditionId ? `https://openlibrary.org/books/${savedEditionId}` : '');
    const workUrl = book.workKey
      ? `https://openlibrary.org/${String(book.workKey).replace(/^\/+/, '')}`
      : '';
    const recordUrl = editionUrl || workUrl;
    const recordLinkLabel = book.provider === 'internet-archive'
      ? 'View on Internet Archive'
      : book.provider === 'google-books'
        ? 'View on Google Books'
        : 'Open selected edition';
    const titleText = escapeHtml(String(book.title || 'Untitled'));
    const subtitleText = book.subtitle ? escapeHtml(String(book.subtitle)) : '';
    const publicationText = book.pubDate
      ? `Published: ${escapeHtml(String(book.pubDate))}`
      : 'Publication date unknown';
    const rating = communityRating({
      ratings_average: book.communityRating?.average,
      ratings_count: book.communityRating?.count,
    });
    return `
    <div class="search-card">
      <div>
        ${coverImage
          ? `<img src="${coverImage}" alt="${titleText}" loading="${index === 0 ? 'eager' : 'lazy'}" decoding="async"${index === 0 ? ' fetchpriority="high"' : ''} />`
          : '<div class="search-cover-placeholder">NO IMAGE</div>'
        }
        <h5>${titleText}</h5>
        ${subtitleText ? `<p class="subtitle">${subtitleText}</p>` : ''}
        <p class="author-text">${authorLinksMarkup(book.author || 'Unknown Author')}</p>
        <p class="pub-date">${publicationText}</p>
        ${rating ? `<p class="community-rating" title="${escapeHtml(communityRatingLabel(rating))}"><span aria-hidden="true">${escapeHtml(communityRatingText(rating))}</span><span class="visually-hidden">${escapeHtml(communityRatingLabel(rating))}</span></p>` : ''}
        <a class="selected-edition-link" href="${escapeHtml(recordUrl || '#')}" target="_blank" rel="noopener noreferrer" ${recordUrl ? '' : 'hidden'}>${recordLinkLabel}</a>
        ${book.workKey ? `<button type="button" class="edition-button" data-book-index="${index}" data-preferred-edition="${escapeHtml(String(savedEditionKey || ''))}">Browse editions${book.editionCount ? ` (${book.editionCount})` : ''}</button>` : ''}
      </div>
      <div class="shelf-control">
        <button type="button" class="shelf-primary">Plan to Read</button>
        <button type="button" class="shelf-toggle" aria-label="Choose a reading list" aria-haspopup="menu" aria-expanded="false">▾</button>
        <div class="shelf-menu" role="menu" hidden>
          <button type="button" role="menuitem" data-status="Plan to Read">Plan to Read</button>
          <button type="button" role="menuitem" data-status="Reading">Reading</button>
          <button type="button" role="menuitem" data-status="Read">Read</button>
          <div class="shelf-menu-divider" role="separator"></div>
          <button type="button" role="menuitem" data-action="remove" hidden>Delete from My Lists</button>
        </div>
      </div>
    </div>
  `;
  }).join('');

  container.querySelectorAll<HTMLElement>('.search-card').forEach((card, index) => {
    const image = card.querySelector<HTMLImageElement>('img');
    const fallback = cachedCoverUrl(books[index].heroImage);
    if (image && fallback) image.dataset.fallbackImage = fallback;
    const title = card.querySelector<HTMLElement>('h5');
    if (title) {
      title.tabIndex = 0;
      title.setAttribute('role', 'button');
      title.setAttribute('aria-label', `View details of ${books[index].title}`);
      title.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        title.click();
      });
    }
    card.addEventListener('click', (event) => {
      if ((event.target as HTMLElement).closest('button, a, input, select, .shelf-control')) return;
      event.stopPropagation();
      const book = books[index];
      const savedBook = getSavedBooks().find((item: any) => isSameBook(item, book));
      const link = card.querySelector<HTMLAnchorElement>('.selected-edition-link');
      window.dispatchEvent(new CustomEvent('library:book-details', {
        detail: {
          card,
          cover: card.querySelector<HTMLImageElement>('img'),
          book: { ...book, ...savedBook, editionUrl: link?.hidden ? '' : link?.href },
        },
      }));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('.edition-button').forEach((button) => {
    const book = books[Number(button.dataset.bookIndex)];
    const card = button.closest<HTMLElement>('.search-card');
    if (book && card) {
      button.dataset.work = book.workKey || '';
      button.dataset.title = book.title || '';
      button.dataset.author = book.author || '';
      button.dataset.editionKey = button.dataset.preferredEdition || '';
      button.dataset.editionLanguage = (editionLanguage.includes(',') ? '' : editionLanguage) || book.editionLanguage || '';
      button.dataset.editionCount = String(book.editionCount || 0);
      button.dataset.heroImage = book.heroImage || '';
      button.addEventListener('click', () => {
        window.dispatchEvent(new CustomEvent('library:browse-editions', { detail: { button } }));
      });
    }
  });

  container.querySelectorAll<HTMLElement>('.shelf-control').forEach((control, index) => {
    const book = books[index];
    const primaryButton = control.querySelector<HTMLButtonElement>('.shelf-primary')!;
    const toggleButton = control.querySelector<HTMLButtonElement>('.shelf-toggle')!;
    const menu = control.querySelector<HTMLElement>('.shelf-menu')!;
    const removeButton = control.querySelector<HTMLButtonElement>('[data-action="remove"]')!;
    const savedBook = savedBooks.find((item: any) => isSameBook(item, book));
    const collectionBook = libraryBooks.find((item: any) =>
      shelfLabels[item.status] && isSameBook(item, book)
    );
    let currentStatus = savedBook?.status || collectionBook?.status || null;
    let hasSavedShelf = Boolean(savedBook || collectionBook);
    let hasLocalSavedBook = Boolean(savedBook);

    function updateShelfControl(status: string) {
      const label = shelfLabels[status] || shelfLabels['Plan to Read'];
      primaryButton.textContent = `${hasSavedShelf ? '✓ ' : ''}${label}`;
      primaryButton.title = hasSavedShelf ? 'Remove from My Lists' : 'Add to Plan to Read';
      control.classList.toggle('is-saved', hasSavedShelf);
      removeButton.hidden = !hasLocalSavedBook;
      menu.querySelectorAll<HTMLButtonElement>('[data-status]').forEach((option) => {
        if (option.dataset.status === status) {
          option.setAttribute('aria-current', 'true');
        } else {
          option.removeAttribute('aria-current');
        }
      });
    }

    updateShelfControl(currentStatus || 'Plan to Read');

    const toggleShelfMenu = () => {
      const shouldOpen = menu.hidden;
      closeShelfMenus();
      menu.hidden = !shouldOpen;
      toggleButton.setAttribute('aria-expanded', String(shouldOpen));
    };

    primaryButton.addEventListener('click', (event) => {
      if (hasSavedShelf) {
        event.stopPropagation();
        removeBookFromShelf();
        return;
      }
      const updatedBook = saveBookToShelf(book, 'Plan to Read');
      currentStatus = updatedBook.status;
      hasSavedShelf = true;
      hasLocalSavedBook = true;
      updateShelfControl(updatedBook.status);
    });

    toggleButton.addEventListener('click', (event) => {
      event.stopPropagation();
      toggleShelfMenu();
    });

    menu.querySelectorAll<HTMLButtonElement>('[data-status]').forEach((option) => {
      option.addEventListener('click', () => {
        const updatedBook = saveBookToShelf(book, option.dataset.status || 'Plan to Read');
        currentStatus = updatedBook.status;
        hasSavedShelf = true;
        hasLocalSavedBook = true;
        updateShelfControl(updatedBook.status);
        menu.hidden = true;
        toggleButton.setAttribute('aria-expanded', 'false');
      });
    });

    const removeBookFromShelf = () => {
      if (!hasLocalSavedBook) return;
      const saved = getSavedBooks().find((item: any) => isSameBook(item, book));
      if (!saved) return;
      window.dispatchEvent(new CustomEvent('library:book-removed', { detail: saved }));
      currentStatus = collectionBook?.status || null;
      hasSavedShelf = Boolean(collectionBook);
      hasLocalSavedBook = false;
      updateShelfControl('Plan to Read');
      menu.hidden = true;
      toggleButton.setAttribute('aria-expanded', 'false');
    };
    removeButton.addEventListener('click', removeBookFromShelf);
    control.addEventListener('library:shelf-sync', () => {
      const saved = getSavedBooks().find((item: any) => isSameBook(item, book));
      currentStatus = saved?.status || collectionBook?.status || null;
      hasSavedShelf = Boolean(saved || collectionBook);
      hasLocalSavedBook = Boolean(saved);
      updateShelfControl(currentStatus || 'Plan to Read');
    });
  });
}

function authorLinksMarkup(author: string) {
  const authors = splitAuthors(author);
  if (authors.length === 0 || authors.every((name) => name.toLowerCase() === 'unknown author')) {
    return 'Unknown Author';
  }

  return authors.map((name, index) => {
    if (name.toLowerCase() === 'unknown author') {
      return `${index > 0 ? ', ' : ''}Unknown Author`;
    }
    return `
    ${index > 0 ? ', ' : ''}<a
      href="?panel=search-db&query=${encodeURIComponent(name)}&author=1&author_exact=1"
      class="author-search-link"
      data-author-query="${escapeHtml(name)}"
      data-author-exact="true"
    >${escapeHtml(name)}</a>
  `;
  }).join('');
}

async function performSearch(
  query: string,
  page: number = 1,
  authorOnly = false,
  authorKey = '',
  authorExact = false,
  sort = currentSort,
  language = currentLanguage,
  hideAdded = currentHideAdded,
) {
  clearTimeout(pageSizeRefreshTimer);
  const pageSize = searchPageSize;
  currentQuery = query;
  updateTrendingVisibility();
  currentPage = page;
  currentSort = sort;
  currentLanguage = language;
  currentAuthorOnly = authorOnly;
  currentAuthorKey = authorKey;
  currentAuthorExact = authorExact;
  currentHideAdded = hideAdded;
  searchSortSelect.value = sort;
  searchLanguageSelect.value = language;
  updateSearchResetButton();

  const savedBooks = getSavedBooks();
  const normalizedQuery = query.toLowerCase();
  const normalizedIsbnQuery = query
    .replace(/^ISBN(?:-1[03])?\s*[:#]?\s*/i, '')
    .replace(/[\s-]/g, '')
    .toUpperCase();
  const hasLocalMatches = savedBooks.some((book: any) => {
    const title = String(book.title || '').toLowerCase();
    const subtitle = String(book.subtitle || '').toLowerCase();
    const author = String(book.author || '').toLowerCase();
    const isbn = String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase();
    const matchesIsbn = normalizedIsbnQuery.length >= 10 && isbn.includes(normalizedIsbnQuery);
    const matchesQuery = authorOnly
      ? author.includes(normalizedQuery)
      : title.includes(normalizedQuery)
        || subtitle.includes(normalizedQuery)
        || author.includes(normalizedQuery)
        || matchesIsbn;
    return matchesQuery && (!language || !book.editionLanguage || language.split(',').includes(book.editionLanguage));
  });
  const savedSearchMatches = hideAdded
    ? [
        ...savedBooks,
        ...libraryBooks.filter((book: any) => shelfLabels[book.status]),
      ].filter((book: any) => {
          const title = String(book.title || '').toLowerCase();
          const subtitle = String(book.subtitle || '').toLowerCase();
          const author = String(book.author || '').toLowerCase();
          const isbn = String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase();
          const matchesIsbn = normalizedIsbnQuery.length >= 10 && isbn.includes(normalizedIsbnQuery);
          const matchesQuery = authorOnly
            ? author.includes(normalizedQuery)
            : title.includes(normalizedQuery)
              || subtitle.includes(normalizedQuery)
              || author.includes(normalizedQuery)
              || matchesIsbn;
          return matchesQuery && (!language || !book.editionLanguage || language.split(',').includes(book.editionLanguage));
        })
    : [];
  const excludedWorkKeys = Array.from(new Set(savedSearchMatches
        .map((book: any) => String(book.workKey || (String(book.key || '').startsWith('/works/') ? book.key : '')))
        .filter((workKey: string) => /^\/?works\/OL\d+W$/i.test(workKey))
        .map((workKey: string) => workKey.startsWith('/') ? workKey : `/${workKey}`)));
  const excludeWorkKeyParams = excludedWorkKeys
    .map((workKey: string) => `&exclude_work_key=${encodeURIComponent(workKey)}`)
    .join('');
  const excludedIsbns = Array.from(new Set(savedSearchMatches
    .map((book: any) => String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase())
    .filter((isbn: string) => /^(?:\d{9}[\dX]|\d{13})$/.test(isbn))));
  const excludeIsbnParams = excludedIsbns
    .map((isbn: string) => `&exclude_isbn=${encodeURIComponent(isbn)}`)
    .join('');

  const keepResults = keepResultsOnNextSearch;
  keepResultsOnNextSearch = false;
  if (!keepResults) {
    lastAutoRefreshWidth = -1;
    resultsContainer.innerHTML = skeletonCards(Math.min(pageSize, 12), 'Searching...');
    summaryContainer.innerHTML = '';
    summaryContainer.dataset.state = '';
    paginationContainer.innerHTML = '';
  }

  const requestId = ++searchRequestId;
  searchLoading = true;

  try {
    const authorParam = authorOnly ? '&author=1' : '';
    const authorKeyParam = authorKey ? `&author_key=${encodeURIComponent(authorKey)}` : '';
    const authorExactParam = authorExact ? '&author_exact=1' : '';
    const sortParam = `&sort=${encodeURIComponent(sort)}`;
    const languageParam = language ? `&language=${encodeURIComponent(language)}` : '';
    const readableParam = currentReadableOnly ? '&readable=1' : '';
    const res = await fetch(`/api/search-books.json?q=${encodeURIComponent(query)}${authorParam}${authorKeyParam}${authorExactParam}${sortParam}${languageParam}${readableParam}${excludeWorkKeyParams}${excludeIsbnParams}&discover_languages=1&page=${page}&limit=${pageSize}`);
    const data = await res.json();

    if (requestId !== searchRequestId) return;

    const { books = [], totalResults = 0, totalPages = 0, languages = [] } = data;
    const searchUnavailable = data.searchUnavailable === true;
    // Any fallback provider (Google Books or Internet Archive) is treated the same way.
    const isInternetArchive = data.searchProvider === 'internet-archive' || data.searchProvider === 'google-books';
    const fallbackName = data.searchProvider === 'google-books' ? 'Google Books' : 'Internet Archive';
    // Saved copies may be non-readable editions, so readable mode shows only search results.
    const localMatches = isInternetArchive || searchUnavailable || currentReadableOnly ? [] : savedBooks.filter((book: any) => {
      const title = String(book.title || '').toLowerCase();
      const subtitle = String(book.subtitle || '').toLowerCase();
      const author = String(book.author || '').toLowerCase();
      const isbn = String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase();
      const matchesIsbn = normalizedIsbnQuery.length >= 10 && isbn.includes(normalizedIsbnQuery);
      const matchesLanguage = !currentLanguage
        || (book.editionLanguage
          ? currentLanguage.split(',').includes(book.editionLanguage)
          : books.some((result: any) => isSameBook(result, book)));
      return matchesLanguage && (currentAuthorOnly
        ? author.includes(normalizedQuery)
        : title.includes(normalizedQuery)
          || subtitle.includes(normalizedQuery)
          || author.includes(normalizedQuery)
          || matchesIsbn);
    });
    const savedWorkKeys = new Set(
      localMatches
        .map((book: any) => book.workKey || (String(book.key || '').startsWith('/works/') ? book.key : ''))
        .filter(Boolean),
    );
    const addedBooks = [
      ...savedBooks,
      ...libraryBooks.filter((book: any) => shelfLabels[book.status]),
    ];
    const normalizeEditionKey = (value: unknown) =>
      String(value || '').match(/OL\d+M/i)?.[0].toUpperCase() || '';
    const savedEditionKeys = new Set(addedBooks
      .flatMap((book: any) => [book.editionKey, ...(Array.isArray(book.editionKeys) ? book.editionKeys : [])])
      .map(normalizeEditionKey)
      .filter(Boolean));
    const savedIsbns = new Set(addedBooks
      .map((book: any) => String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase())
      .filter(Boolean));
    const localMatchesOnPage = localMatches.filter((book: any) =>
      books.some((result: any) =>
        (book.workKey && book.workKey === (result.workKey || result.key))
        || isSameBook(result, book),
      ),
    );
    const workResults = books.filter((result: any) => {
      if (savedWorkKeys.has(result.workKey || result.key)) return false;
      if (!hideAdded) return true;
      const resultEditionKeys = [result.editionKey, ...(Array.isArray(result.editionKeys) ? result.editionKeys : [])]
        .map(normalizeEditionKey)
        .filter(Boolean);
      if (resultEditionKeys.some((editionKey: string) => savedEditionKeys.has(editionKey))) return false;
      const resultIsbn = String(result.isbn || '').replace(/[\s-]/g, '').toUpperCase();
      return !resultIsbn || !savedIsbns.has(resultIsbn);
    });
    const localOnlyMatches = !searchUnavailable && !hideAdded && page === 1
      ? localMatches.filter((book: any) => !book.workKey && !localMatchesOnPage.includes(book))
      : [];
    const useLocalResults = !searchUnavailable && !isInternetArchive && !currentReadableOnly && hasLocalMatches && books.length === 0;
    const prioritizedLocalMatches = !searchUnavailable && !hideAdded && (data.allResults || useLocalResults)
      ? localMatches
      : hideAdded ? [] : [...localMatchesOnPage, ...localOnlyMatches];
    const sortedLocalMatches = [...prioritizedLocalMatches].sort((first: any, second: any) => {
      if (sort.startsWith('title')) {
        const titleComparison = String(first.title || '').localeCompare(
          String(second.title || ''),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        const subtitleComparison = String(first.subtitle || '').localeCompare(
          String(second.subtitle || ''),
          undefined,
          { numeric: true, sensitivity: 'base' },
        );
        const comparison = titleComparison || subtitleComparison;
        return sort === 'title-desc' ? -comparison : comparison;
      }
      if (sort.startsWith('year')) {
        const firstYear = Number(String(first.pubDate || '').match(/\d{4}/)?.[0]) || 0;
        const secondYear = Number(String(second.pubDate || '').match(/\d{4}/)?.[0]) || 0;
        return sort === 'year-desc' ? secondYear - firstYear : firstYear - secondYear;
      }
      return 0;
    });
    const extraLocalMatches = sortedLocalMatches.filter((book: any) =>
      !workResults.some((result: any) => isSameBook(result, book)),
    );
    const localMatchCount = Math.min(extraLocalMatches.length, pageSize);
    const pageLocalMatches = page === 1 ? extraLocalMatches : [];
    const orderedResults = data.allResults
      ? [...extraLocalMatches, ...workResults]
      : [
      ...pageLocalMatches.slice(0, localMatchCount),
      ...workResults.slice(0, pageSize - pageLocalMatches.length),
        ];
    const displayTotalResults = hideAdded && data.allResults
      ? orderedResults.length
      : Math.max(totalResults, orderedResults.length);
        const hasCompleteResults = data.allResults || useLocalResults;
        const displayTotalPages = hasCompleteResults
      ? Math.ceil(displayTotalResults / pageSize)
      : totalPages;
        const displayBooks = hasCompleteResults
      ? orderedResults.slice((page - 1) * pageSize, page * pageSize)
      : orderedResults;
        const searchNotice = isInternetArchive
          ? `Open Library is temporarily unavailable. Showing ${fallbackName} results instead.`
          : searchUnavailable
            ? 'Open Library search is temporarily unavailable. Please try again later.'
          : totalResults === 0 && localMatches.length > 0
            ? 'No Open Library matches; showing your saved matches.'
            : '';
        summaryContainer.dataset.state = searchUnavailable || isInternetArchive ? 'warning' : '';
    const languageNames: Record<string, string> = {
      cpf: 'French-based Creole', mul: 'Multiple languages', tib: 'Tibetan', tlh: 'Klingon',
      und: 'Unknown', zxx: 'No linguistic content',
    };
    const intlLanguageNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
    const getLanguageName = (code: string) => {
      if (['und', 'unknown', 'unknown language'].includes(code.toLowerCase())) return 'Unknown';
      if (languageNames[code]) return languageNames[code];
      try {
        return intlLanguageNames.of(code) || code.toUpperCase();
      } catch {
        return code.toUpperCase();
      }
    };
    const matchingLibraryBooks = libraryBooks.filter((book: any) => {
      const title = String(book.title || '').toLowerCase();
      const author = String(book.author || '').toLowerCase();
      const isbn = String(book.isbn || '').replace(/[\s-]/g, '').toUpperCase();
      const matchesIsbn = normalizedIsbnQuery.length >= 10 && isbn.includes(normalizedIsbnQuery);
      return (currentAuthorOnly ? author.includes(normalizedQuery) : title.includes(normalizedQuery) || author.includes(normalizedQuery) || matchesIsbn);
    });
    const availableLanguages = Array.from(new Set([
      ...languages,
      ...localMatches.flatMap((book: any) => [book.editionLanguage, book.language]),
      ...matchingLibraryBooks.flatMap((book: any) => [book.editionLanguage, book.language]),
    ].map((code: any) => String(code || '').toLowerCase()).filter(Boolean)))
      .sort((first, second) => {
        const firstUnknown = ['und', 'unknown', 'unknown language'].includes(first);
        const secondUnknown = ['und', 'unknown', 'unknown language'].includes(second);
        if (firstUnknown !== secondUnknown) return firstUnknown ? 1 : -1;
        return getLanguageName(first).localeCompare(getLanguageName(second));
      });
    searchLanguageSelect.value = language;
    searchLanguageSelect.setOptions(availableLanguages, getLanguageName);
    searchLanguageSelect.disabled = availableLanguages.length === 0;
    currentLanguage = searchLanguageSelect.value;

    if (displayBooks.length === 0) {
      const isIsbnQuery = !authorOnly && /^(?:\d{9}[\dX]|\d{13})$/.test(normalizedIsbnQuery);
      if (isIsbnQuery && !isInternetArchive && !searchUnavailable) {
        const emptyState = document.createElement('div');
        emptyState.className = 'isbn-empty-state';
        const heading = document.createElement('h3');
        heading.textContent = 'No books found for this ISBN';
        const message = document.createElement('p');
        message.append('Open Library has no record of ISBN ');
        const isbn = document.createElement('strong');
        isbn.textContent = normalizedIsbnQuery;
        message.append(isbn, '. You can add it so it can be found and added to your lists.');
        const addLink = document.createElement('a');
        addLink.href = 'https://openlibrary.org/books/add';
        addLink.target = '_blank';
        addLink.rel = 'noopener noreferrer';
        addLink.className = 'isbn-empty-state-link';
        const arrow = document.createElement('span');
        arrow.setAttribute('aria-hidden', 'true');
        arrow.textContent = '↗';
        addLink.append('Add book to Open Library', arrow);
        emptyState.append(heading, message, addLink);
        resultsContainer.replaceChildren(emptyState);
      } else {
        resultsContainer.innerHTML = '<p>No books found.</p>';
      }
      summaryContainer.textContent = isInternetArchive
        ? `${searchNotice} No results found in ${fallbackName}.`
        : searchNotice;
      return;
    }

    const startItem = (page - 1) * pageSize + 1;
    const endItem = startItem + displayBooks.length - 1;
    const resultCount = displayTotalResults === 1
      ? '1 of 1 results'
      : `${startItem}–${endItem} of ${displayTotalResults} results`;
    const resultSource = isInternetArchive ? ` from ${fallbackName}.` : '';
    if (isInternetArchive || searchUnavailable) {
      const notice = document.createElement('span');
      notice.textContent = searchNotice;
      const count = document.createElement('span');
      count.textContent = `Showing ${resultCount}${resultSource}`;
      summaryContainer.replaceChildren(notice, document.createElement('br'), count);
    } else {
      summaryContainer.textContent = `${searchNotice ? `${searchNotice} ` : ''}Showing ${resultCount}${resultSource}`;
    }

    renderBookCards(resultsContainer, displayBooks, { isInternetArchive, editionLanguage: currentLanguage });

    if (displayTotalPages > 1) {
      paginationContainer.innerHTML = `
        <button id="prev-page" ${page <= 1 ? 'disabled' : ''}>← Previous</button>
        <form id="go-to-page-form" class="page-jump">
          <label for="go-to-page-input">Go to page</label>
          <input id="go-to-page-input" type="number" min="1" max="${displayTotalPages}" step="1" value="${page}" inputmode="numeric" />
          <span>of ${displayTotalPages}</span>
          <button type="submit" formnovalidate>Go</button>
        </form>
        <button id="next-page" ${page >= displayTotalPages ? 'disabled' : ''}>Next →</button>
      `;

      document.getElementById('prev-page')?.addEventListener('click', () => {
        if (currentPage > 1) performSearch(currentQuery, currentPage - 1, currentAuthorOnly, currentAuthorKey, currentAuthorExact, currentSort, currentLanguage);
      });

      document.getElementById('next-page')?.addEventListener('click', () => {
        if (currentPage < displayTotalPages) performSearch(currentQuery, currentPage + 1, currentAuthorOnly, currentAuthorKey, currentAuthorExact, currentSort, currentLanguage);
      });

      document.getElementById('go-to-page-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const input = document.getElementById('go-to-page-input') as HTMLInputElement;
        const requestedPage = Number(input.value);
        if (!Number.isFinite(requestedPage)) return;
        const targetPage = Math.max(1, Math.min(displayTotalPages, Math.trunc(requestedPage)));
        input.value = String(targetPage);
        if (targetPage !== currentPage) {
          performSearch(currentQuery, targetPage, currentAuthorOnly, currentAuthorKey, currentAuthorExact, currentSort, currentLanguage);
        }
      });
    }
  } catch (err) {
    resultsContainer.innerHTML = '<p>An error occurred while fetching books.</p>';
  } finally {
    if (requestId === searchRequestId) {
      searchLoading = false;
      displayedPageSize = pageSize;
      // Re-measure now that results (and possibly a scrollbar) are on screen.
      searchPageSize = getGridPageSize(resultsContainer);
      schedulePageSizeRefresh();
    }
  }
}

window.addEventListener('book-library:author-search', (event) => {
  const detail = (event as CustomEvent<{
    query?: string;
    authorOnly?: boolean;
    authorKey?: string;
    authorExact?: boolean;
  }>).detail;
  const query = detail?.query?.trim();
  if (!query) return;

  searchInput.value = query;
  updateSearchClearButton();
  updateSearchResetButton();
  performSearch(
    query,
    1,
    detail?.authorOnly === true,
    detail?.authorKey || '',
    detail?.authorExact === true,
  );
});

const initialParams = new URLSearchParams(window.location.search);
const initialQuery = initialParams.get('query')?.trim();
if (initialQuery) {
  searchInput.value = initialQuery;
  updateSearchClearButton();
  updateSearchResetButton();
  performSearch(
    initialQuery,
    1,
    initialParams.get('author') === '1',
    initialParams.get('author_key') || '',
    initialParams.get('author_exact') === '1',
    initialParams.get('sort') || currentSort,
    initialParams.get('language') || '',
  );
}

searchInput?.addEventListener('input', () => {
  clearTimeout(debounceTimer);
  updateSearchClearButton();
  updateSearchResetButton();
  summaryContainer.dataset.state = '';
  const query = searchInput.value.trim();

  if (query.length < 3) {
    currentQuery = '';
    currentPage = 1;
    currentAuthorOnly = false;
    currentAuthorKey = '';
    currentAuthorExact = false;
    currentLanguage = '';
    searchRequestId++;
    searchLoading = false;
    displayedPageSize = 0;
    clearTimeout(pageSizeRefreshTimer);
    resultsContainer.innerHTML = '';
    summaryContainer.innerHTML = '';
    paginationContainer.innerHTML = '';
    searchLanguageSelect.clearOptions();
    searchLanguageSelect.disabled = true;
    currentLanguage = '';
    updateTrendingVisibility();
    return;
  }

  debounceTimer = setTimeout(() => {
    performSearch(query, 1, false, '', false, currentSort, '');
  }, 400);
});

searchInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' || event.isComposing) return;
  event.preventDefault();
  clearTimeout(debounceTimer);
  const query = searchInput.value.trim();
  if (query.length < 3) return;
  const unchanged = query === currentQuery;
  performSearch(
    query, 1,
    unchanged ? currentAuthorOnly : false,
    unchanged ? currentAuthorKey : '',
    unchanged ? currentAuthorExact : false,
    currentSort,
    unchanged ? currentLanguage : '',
  );
});

clearSearchButton?.addEventListener('click', () => {
  searchInput.value = '';
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  searchInput.focus();
});

resetSearchFiltersButton?.addEventListener('click', () => {
  clearTimeout(debounceTimer);
  searchInput.value = '';
  searchSortSelect.value = 'relevance';
  searchLanguageSelect.value = '';
  hideAddedToggle.checked = false;
  readableOnlyToggle.checked = false;
  currentSort = 'relevance';
  currentLanguage = '';
  currentHideAdded = false;
  currentReadableOnly = false;
  searchInput.dispatchEvent(new Event('input', { bubbles: true }));
  updateSearchResetButton();
  searchInput.focus();
});

searchSortSelect?.addEventListener('change', () => {
  updateSearchResetButton();
  if (currentQuery) {
    performSearch(
      currentQuery,
      1,
      currentAuthorOnly,
      currentAuthorKey,
      currentAuthorExact,
      searchSortSelect.value,
      currentLanguage,
    );
  }
});

languagePicker.addEventListener('change', (event) => {
  if (event.target !== languagePicker) return;
  currentLanguage = searchLanguageSelect.value;
  updateSearchResetButton();
  if (currentQuery) {
    performSearch(
      currentQuery,
      1,
      currentAuthorOnly,
      currentAuthorKey,
      currentAuthorExact,
      currentSort,
      currentLanguage,
    );
  }
});

hideAddedToggle?.addEventListener('change', () => {
  currentHideAdded = hideAddedToggle.checked;
  updateSearchResetButton();
  if (!currentQuery && !trendingSection.hidden) {
    if (discoveryMode === 'recommended') renderRecommended();
    else if (trendingBooks.length) renderTrending();
  }
  if (currentQuery) {
    performSearch(
      currentQuery,
      1,
      currentAuthorOnly,
      currentAuthorKey,
      currentAuthorExact,
      currentSort,
      currentLanguage,
      currentHideAdded,
    );
  }
});

readableOnlyToggle?.addEventListener('change', () => {
  currentReadableOnly = readableOnlyToggle.checked;
  updateSearchResetButton();
  if (!currentQuery && !trendingSection.hidden && discoveryMode === 'trending') {
    loadTrending(trendingPeriod);
  }
  if (!currentQuery && !trendingSection.hidden && discoveryMode === 'recommended') {
    refreshRecommended();
  }
  if (currentQuery) {
    performSearch(
      currentQuery,
      1,
      currentAuthorOnly,
      currentAuthorKey,
      currentAuthorExact,
      currentSort,
      currentLanguage,
    );
  }
});

function isInMyLists(book: any) {
  return getSavedBooks().some((item: any) => isSameBook(item, book))
    || libraryBooks.some((item: any) => shelfLabels[item.status] && isSameBook(item, book));
}

// Favourites and books already read shape the profile; Plan to Read is a smaller signal.
function getRecommendationSeeds() {
  const books = [
    ...getSavedBooks(),
    ...libraryBooks.filter((book: any) => shelfLabels[book.status]),
  ];
  const candidates = new Map<string, { seed: string; status: string; rating: number; dateAdded: number }>();
  for (const book of books) {
    if (!shelfLabels[book.status]) continue;
    const workKey = String(book.workKey || book.key || '');
    const editionKey = String(book.editionKey || '');
    const seed = /^\/?works\/OL\d+W$/i.test(workKey)
      ? workKey.replace(/^\/?/, '/')
      : editionKey.replace(/^\/?/, '/');
    if (!/^\/(works\/OL\d+W|books\/OL\d+M)$/i.test(seed)) continue;
    const rating = Number(book.rating) || 0;
    if (rating && rating <= 2) continue;
    const candidate = {
      seed,
      status: book.status,
      rating,
      dateAdded: Number(book.dateAdded) || 0,
    };
    const existing = candidates.get(seed);
    const statusWeight = (status: string) => status === 'Read' ? 2 : status === 'Reading' ? 1 : 0;
    if (
      !existing
      || candidate.rating > existing.rating
      || (candidate.rating === existing.rating && statusWeight(candidate.status) > statusWeight(existing.status))
    ) {
      candidates.set(seed, candidate);
    }
  }
  const newestFirst = (first: { rating: number; dateAdded: number }, second: { rating: number; dateAdded: number }) =>
    second.rating - first.rating || second.dateAdded - first.dateAdded;
  const entries = Array.from(candidates.values());
  const favorites = entries.filter((book) => book.rating >= 4).sort(newestFirst);
  const read = entries.filter((book) => book.status === 'Read' && book.rating < 4).sort(newestFirst);
  const reading = entries.filter((book) => book.status === 'Reading' && book.rating < 4).sort(newestFirst);
  const planned = entries.filter((book) => book.status === 'Plan to Read' && book.rating < 4).sort(newestFirst);

  const selected = new Map<string, { seed: string; status: string; rating: number; dateAdded: number }>();
  const add = (booksToAdd: typeof entries, limit: number) => {
    for (const book of booksToAdd) {
      if (selected.size >= limit) break;
      selected.set(book.seed, book);
    }
  };
  add(favorites, MAX_FAVOURITE_RECOMMENDATION_SEEDS);
  add([...read, ...reading], MAX_PRIMARY_RECOMMENDATION_SEEDS);
  add(planned.slice(0, MAX_PLANNED_RECOMMENDATION_SEEDS), MAX_RECOMMENDATION_SEEDS);

  const seeds = Array.from(selected.keys());
  return {
    seeds,
    favorites: seeds.filter((seed) => candidates.get(seed)!.rating >= 4),
    read: seeds.filter((seed) => ['Read', 'Reading'].includes(candidates.get(seed)!.status)),
  };
}

function getRecommendationLanguages() {
  const books = [
    ...getSavedBooks(),
    ...libraryBooks.filter((book: any) => shelfLabels[book.status]),
  ];
  let cachedLanguages: Record<string, string> = {};
  try {
    cachedLanguages = JSON.parse(localStorage.getItem('my-book-library:edition-languages') || '{}') || {};
  } catch {}
  const isLanguage = (value: unknown) => {
    const language = String(value || '').trim().toLowerCase();
    return /^[a-z]{2,3}$/.test(language) && !['und', 'mul', 'zxx'].includes(language);
  };
  const counts = new Map<string, number>();
  const seen = new Set<string>();
  let total = 0;
  for (const book of books) {
    if (!shelfLabels[book.status]) continue;
    const id = String(book.editionKey || book.workKey || book.key || '');
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    const editionId = String(book.editionKey || '').match(/OL\d+M/i)?.[0].toUpperCase() || '';
    const language = [
      book.editionLanguage,
      book.language,
      cachedLanguages[editionId],
      ...(Array.isArray(book.languages) ? book.languages : []),
    ].find(isLanguage);
    if (!language) continue;
    const code = String(language).trim().toLowerCase();
    counts.set(code, (counts.get(code) || 0) + 1);
    total++;
  }
  // Only languages that make up a real share of the lists (at least a quarter).
  return Array.from(counts.entries())
    .sort((first, second) => second[1] - first[1])
    .filter(([, count], index) => index === 0 || count >= total * 0.25)
    .slice(0, 3)
    .map(([language]) => language);
}

function getRecommendationLanguageLabel(languages: string[]) {
  const basis = 'Based mainly on your rated favourites and books you’ve read, with a few Plan to Read picks.';
  if (!languages.length) return basis;
  const displayNames = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
  const names = languages.map((language) => displayNames.of(language) || language.toUpperCase());
  const list = new Intl.ListFormat('en', { type: 'conjunction' }).format(names);
  return `${basis} Showing ${list} editions.`;
}

function renderRecommended() {
  const listBooks = [
    ...getSavedBooks(),
    ...libraryBooks.filter((item: any) => shelfLabels[item.status]),
  ];
  const matchingBooks = recommendedBooks.filter((book) =>
    recommendedShownKeys.has(book.key) || !listBooks.some((item: any) => isSameRecommendedBook(item, book) || isSameBook(item, book)),
  );
  const available = deduplicateRecommendedBooks(matchingBooks);
  const books = available.slice(0, searchPageSize * recommendedScreens);
  books.forEach((book) => recommendedShownKeys.add(book.key));
  trendingShowMoreButton.hidden = available.length <= books.length;
  trendingShowMoreButton.textContent = 'Show more recommendations';
  const renderKey = `${recommendedLoadedSeedKey}|${books.map((book) => book.key).join(',')}`;
  if (renderKey === recommendedRenderedKey) return;
  recommendedRenderedKey = renderKey;
  if (!books.length) {
    trendingContainer.innerHTML = '';
    trendingStatus.textContent = recommendedBooks.length
      ? `You already have these books in your lists. Try adding more books to get fresh recommendations.${recommendedPartial ? ' Some Open Library editions could not be checked; try again shortly.' : ''}`
      : recommendedLoadedSeedKey
        ? `No ${recommendedLoadedSeedKey.endsWith('|true') ? 'readable ' : ''}recommendations found yet. Add more books to your lists and try again.${recommendedPartial ? ' Some Open Library editions could not be checked; try again shortly.' : ''}`
        : 'Add books to Read, Reading or Plan to Read to get recommendations.';
    return;
  }
  trendingStatus.textContent = recommendedPartial
    ? 'Some Open Library editions could not be checked. Showing the matches available; try again shortly for more.'
    : getRecommendationLanguageLabel(getRecommendationLanguages())
      + (getRecommendationSeeds().seeds.length < 5 ? '\nAdd or rate more books for better recommendations.' : '');
  renderBookCards(trendingContainer, books);
}

async function loadRecommended() {
  const { seeds, favorites, read } = getRecommendationSeeds();
  const languages = getRecommendationLanguages();
  const seedKey = `${seeds.join('|')}|${favorites.join('|')}|${read.join('|')}`;
  const readable = currentReadableOnly;
  const requestKey = `${seedKey}|${languages.join(',')}|${readable}`;
  if (!seeds.length) {
    recommendedBooks = [];
    recommendedLoadedSeedKey = requestKey;
    recommendedRenderedKey = '';
    trendingStatus.textContent = 'Add books to Read, Reading or Plan to Read to get recommendations.';
    trendingContainer.innerHTML = '';
    trendingShowMoreButton.hidden = true;
    return;
  }
  if (recommendedLoadedSeedKey === requestKey) {
    renderRecommended();
    return;
  }

  const requestId = ++recommendedRequestId;
  recommendedScreens = 1;
  recommendedRenderedKey = '';
  delete trendingStatus.dataset.state;
  trendingStatus.textContent = 'Finding books based on your lists...';
  trendingContainer.innerHTML = '';
  trendingShowMoreButton.hidden = true;
  try {
    const params = new URLSearchParams();
    seeds.forEach((seed) => params.append('seed', seed));
    favorites.forEach((seed) => params.append('favorite', seed));
    read.forEach((seed) => params.append('read', seed));
    languages.forEach((language) => params.append('language', language));
    if (readable) params.set('readable', '1');
    const response = await fetch(`/api/recommended-books.json?${params}`);
    const data = await response.json();
    if (requestId !== recommendedRequestId) return;
    if (!response.ok || data.error) throw new Error('Recommendations unavailable');
    recommendedBooks = Array.isArray(data.books) ? data.books : [];
    recommendedPartial = data.partial === true;
    recommendedLoadedSeedKey = requestKey;
    if (discoveryMode === 'recommended' && !trendingSection.hidden) renderRecommended();
  } catch {
    if (requestId !== recommendedRequestId) return;
    recommendedBooks = [];
    recommendedPartial = false;
    recommendedLoadedSeedKey = '';
    if (discoveryMode === 'recommended' && !trendingSection.hidden) {
      trendingStatus.textContent = 'Open Library is temporarily unavailable. Please try again later.';
      trendingStatus.dataset.state = 'warning';
    }
  }
}

function renderTrending() {
  const available = currentHideAdded ? trendingBooks.filter((book) => !isInMyLists(book)) : trendingBooks;
  const books = available.slice(0, searchPageSize * trendingShowMoreScreens);
  trendingShowMoreButton.hidden = available.length <= books.length;
  trendingShowMoreButton.textContent = 'Show more trending books';
  // Skip identical re-renders so resizing never makes the covers blink.
  const renderKey = `${trendingLoadedPeriod}|${trendingLoadedReadable}|${currentHideAdded}|${books.map((book) => book.key).join(',')}`;
  if (renderKey === trendingRenderedKey) return;
  trendingRenderedKey = renderKey;
  if (!books.length) {
    trendingContainer.innerHTML = '';
    trendingStatus.textContent = trendingBooks.length
      ? 'Every trending book is already in your lists.'
      : `No ${trendingLoadedReadable ? 'readable ' : ''}trending books ${trendingPeriodLabels[trendingLoadedPeriod]}.`;
    return;
  }
  trendingStatus.textContent = '';
  renderBookCards(trendingContainer, books);
}

async function loadTrending(period: string) {
  const requestId = ++trendingRequestId;
  trendingTabs.forEach((tab) => tab.setAttribute('aria-pressed', String(tab.dataset.period === period)));
  delete trendingStatus.dataset.state;
  trendingStatus.textContent = 'Loading trending books...';
  trendingContainer.innerHTML = skeletonCards(Math.min(searchPageSize || 12, 12));
  trendingShowMoreButton.hidden = true;
  trendingShowMoreScreens = 1;
  trendingRenderedKey = '';
  const readable = currentReadableOnly;
  try {
    const response = await fetch(`/api/trending-books.json?period=${encodeURIComponent(period)}${readable ? '&readable=1' : ''}&v=3`);
    const data = await response.json();
    if (requestId !== trendingRequestId) return;
    if (!response.ok || data.error) throw new Error('Trending books unavailable');
    trendingBooks = Array.isArray(data.books) ? data.books : [];
    trendingLoadedPeriod = period;
    trendingLoadedReadable = readable;
    if (discoveryMode === 'trending' && !trendingSection.hidden) renderTrending();
  } catch {
    if (requestId !== trendingRequestId) return;
    trendingBooks = [];
    trendingLoadedPeriod = '';
    trendingContainer.querySelectorAll('.skeleton-card').forEach((card) => card.remove());
    if (discoveryMode === 'trending' && !trendingSection.hidden) {
      trendingStatus.textContent = 'Open Library is temporarily unavailable. Please try again later.';
      trendingStatus.dataset.state = 'warning';
    }
  }
}

function refreshRecommended() {
  recommendedShownKeys = new Set();
  recommendedRenderedKey = '';
  loadRecommended();
}

function updateTrendingVisibility() {
  trendingSection.hidden = Boolean(currentQuery);
  updateStacksVisibility();
  if (trendingSection.hidden) return;
  if (discoveryMode === 'recommended') {
    refreshRecommended();
  } else if (!isTrendingLoaded()) {
    loadTrending(trendingPeriod);
  }
}

discoveryTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const mode = tab.dataset.discovery || 'trending';
    if (mode === discoveryMode) return;
    discoveryMode = mode;
    trendingRenderedKey = '';
    recommendedRenderedKey = '';
    discoveryTabs.forEach((item) =>
      item.setAttribute('aria-pressed', String(item.dataset.discovery === discoveryMode)),
    );
    trendingPeriodControls.hidden = discoveryMode !== 'trending';
    if (discoveryMode === 'recommended') {
      refreshRecommended();
    } else if (isTrendingLoaded()) {
      renderTrending();
    } else {
      loadTrending(trendingPeriod);
    }
  });
});

trendingTabs.forEach((tab) => {
  tab.addEventListener('click', () => {
    const period = tab.dataset.period || 'daily';
    if (period === trendingPeriod && isTrendingLoaded()) return;
    trendingPeriod = period;
    loadTrending(period);
  });
});

trendingShowMoreButton.addEventListener('click', () => {
  if (discoveryMode === 'recommended') {
    recommendedScreens++;
    renderRecommended();
  } else {
    trendingShowMoreScreens++;
    renderTrending();
  }
});

updateTrendingVisibility();
// Recommendations are left as they are while open; see recommendedShownKeys.
window.addEventListener('library:cloud-updated', () => {
  trendingRenderedKey = '';
  if (discoveryMode === 'trending' && !trendingSection.hidden && trendingBooks.length) renderTrending();
  // Lists that arrive after the tab opened (e.g. from another device) still get recommendations.
  if (discoveryMode === 'recommended' && !trendingSection.hidden && recommendedShownKeys.size === 0) loadRecommended();
  if (!stacksSection.hidden && selectedStack) renderStack();
});

function renderStack() {
  const books = currentHideAdded ? stackBooks.filter((book) => !isInMyLists(book)) : stackBooks;
  renderBookCards(stackContainer, books);
  stackMore.hidden = !stackHasMore || stackLoading;
  if (!stackLoading && stackRetry.hidden) {
    delete stackStatus.dataset.state;
    stackStatus.textContent = books.length
      ? `${books.length} books shown. Subject-based picks from Open Library${selectedStack === 'featured' ? '; Featured explores popular fiction' : ''}.`
      : stackBooks.length
        ? 'These books are already in your lists. Show more to keep exploring.'
        : `No ${currentReadableOnly ? 'readable ' : ''}books found in this stack.`;
  }
}

async function loadStackPage(page: number) {
  if (!selectedStack) return;
  stackController?.abort();
  const controller = new AbortController();
  stackController = controller;
  const requestId = ++stackRequestId;
  const stack = selectedStack;
  const readable = currentReadableOnly;
  stackReadable = readable;
  stackLoading = true;
  stackRetry.hidden = true;
  stackMore.hidden = true;
  stackContainer.setAttribute('aria-busy', 'true');
  delete stackStatus.dataset.state;
  stackStatus.textContent = page === 1 ? 'Loading this stack...' : 'Loading more books...';
  if (page === 1 && stackBooks.length === 0) stackContainer.innerHTML = skeletonCards(12);
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const params = new URLSearchParams({ stack, page: String(page), readable: readable ? '1' : '0' });
    const response = await fetch(`/api/book-stacks.json?${params}`, { signal: controller.signal });
    const data = await response.json();
    if (requestId !== stackRequestId) return;
    if (!response.ok) throw new Error(data.error || 'Could not load this stack. Please try again.');
    if (data.stack !== stack || data.page !== page || !Array.isArray(data.books)
      || typeof data.hasMore !== 'boolean'
      || data.books.some((book: any) => !book || typeof book.title !== 'string' || typeof book.workKey !== 'string')) {
      throw new Error('Open Library returned invalid stack results. Please try again.');
    }
    const existing = new Set(stackBooks.map((book) => book.workKey));
    stackBooks = page === 1 ? data.books : [
      ...stackBooks, ...data.books.filter((book: any) => !existing.has(book.workKey)),
    ];
    stackPage = page;
    stackHasMore = data.hasMore && page < 100;
    stackLoading = false;
    renderStack();
  } catch (error) {
    if (requestId !== stackRequestId) return;
    stackStatus.textContent = controller.signal.aborted
      ? 'Loading this stack took too long. Please try again.'
      : error instanceof Error ? error.message : 'Could not load this stack. Please try again.';
    stackStatus.dataset.state = 'warning';
    stackRetry.hidden = false;
    stackContainer.querySelectorAll('.skeleton-card').forEach((card) => card.remove());
  } finally {
    clearTimeout(timeout);
    if (requestId === stackRequestId) {
      stackLoading = false;
      stackContainer.setAttribute('aria-busy', 'false');
      stackController = null;
    }
  }
}

function updateStacksVisibility() {
  stacksSection.hidden = Boolean(currentQuery || searchInput.value.trim());
  if (stacksSection.hidden) {
    stackController?.abort();
    stackController = null;
    stackRequestId++;
    stackLoading = false;
    stackContainer.setAttribute('aria-busy', 'false');
    return;
  }
  if (!selectedStack) return;
  if (stackLoading && stackReadable === currentReadableOnly) return;
  if (stackReadable !== currentReadableOnly || stackPage === 0) {
    stackBooks = [];
    stackPage = 0;
    stackHasMore = false;
    stackContainer.replaceChildren();
    void loadStackPage(1);
  } else {
    renderStack();
  }
}

stackTiles.forEach((tile) => tile.addEventListener('click', () => {
  const stack = tile.dataset.stack || '';
  if (selectedStack === stack) return;
  selectedStack = stack;
  stackTitle.textContent = tile.querySelector(':scope > span:last-child')?.textContent || stack;
  stackContent.hidden = false;
  stackBooks = [];
  stackPage = 0;
  stackHasMore = false;
  stackContainer.replaceChildren();
  stackTiles.forEach((item) => item.setAttribute('aria-pressed', String(item === tile)));
  void loadStackPage(1);
}));
stackMore.addEventListener('click', () => {
  if (!stackLoading && stackHasMore) void loadStackPage(stackPage + 1);
});
stackRetry.addEventListener('click', () => {
  if (!stackLoading) void loadStackPage(stackPage + 1);
});
hideAddedToggle.addEventListener('change', () => {
  if (!stacksSection.hidden && selectedStack) renderStack();
});
readableOnlyToggle.addEventListener('change', updateStacksVisibility);
searchInput.addEventListener('input', updateStacksVisibility);
updateStacksVisibility();

document.addEventListener('click', (event) => {
  if (!(event.target as HTMLElement).closest('.shelf-control')) closeShelfMenus();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeShelfMenus();
});
