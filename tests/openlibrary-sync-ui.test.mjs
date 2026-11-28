import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';
import ts from 'typescript';
import { preserveOpenLibraryEdits } from '../src/lib/openlibrary-sync.ts';

const page = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/scripts/library-page.ts', import.meta.url), 'utf8');
const start = page.indexOf('type OpenLibrarySyncOptions =');
const end = page.indexOf('function countBrowserOnlyBooks()', start);
assert.ok(start >= 0 && end > start);
const script = ts.transpile(page.slice(start, end), { target: ts.ScriptTarget.ES2022 });

function setup(books, responseBooks = books, incompleteShelves = []) {
  const storage = new Map();
  let finishRequest;
  const context = vm.createContext({
    localBooks: structuredClone(books),
    AbortSignal,
    structuredClone,
    preserveOpenLibraryEdits,
    websiteAccountGeneration: 0,
    websiteAccountCheck: Promise.resolve(),
    accountDialog: { close() {} },
    openLibrarySyncMessage: { textContent: '' },
    openLibrarySyncSubmit: { disabled: false },
    openLibrarySyncDialog: { open: true, showModal() { this.open = true; }, close() { throw new Error('Unexpected dialog close'); } },
    window: {
      confirm: () => true,
      location: { reload() { throw new Error('Unexpected reload'); } },
      setTimeout() { throw new Error('Unexpected delayed navigation'); },
    },
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    },
    openLibraryUsernameKey: 'username',
    openLibraryLastSyncKey: 'lastSync',
    openLibraryLastSyncResultKey: 'lastResult',
    getOpenLibraryPushUser: () => 'reader',
    cloudLibrary: { sync: async () => true },
    flushOpenLibraryChanges: async () => {},
    readPendingOpenLibraryChanges: () => [],
    openLibrarySyncRunning: false,
    updateAccountButton: () => {},
    setOpenLibrarySyncLocked: () => {},
    fetch: () => new Promise((resolve) => { finishRequest = resolve; }),
    createSyncBookIndex: (items, matches) => ({
      findIndex: (book) => items.findIndex((item) => matches(item, book)),
      find: (book) => items.find((item) => matches(item, book)),
      set: (index, book) => { items[index] = book; },
    }),
    workIdOf: (book) => book.workKey || book.key,
    isSameBook: (a, b) => a.key === b.key,
    saveLocalBooksWithoutPush: () => {},
    viewRefreshes: 0,
    refreshLibraryView: () => { context.viewRefreshes++; },
    updateOpenLibrarySyncLabel: () => {},
    showOpenLibraryStatus: (message) => { context.status = message; },
    showOpenLibrarySyncWarning: (message) => { context.warning = message; },
  });
  vm.runInContext(script, context);
  return {
    context,
    async sync(options = {}, duringPull = () => {}) {
      const promise = context.syncOpenLibrary('reader', options);
      // Let the cloud sync and pending-write checks finish before resolving the pull.
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(context.openLibrarySyncMessage.textContent,
        'Your synced books are ready to use.\nChecking for updates from Open Library...');
      duringPull(context);
      finishRequest({
        ok: true,
        json: async () => ({ books: structuredClone(responseBooks), incompleteShelves }),
      });
      await promise;
    },
  };
}

const book = {
  key: '/works/OL1W', title: 'Original', status: 'Read', dateAdded: 1,
  isbn: null, publisher: null, openLibrarySyncUsername: 'reader', openLibraryRemoved: false,
};

test('changed sync updates the list in place and leaves the dialog open', async () => {
  const { context, sync } = setup([book], [{ ...book, title: 'Updated' }]);
  await sync();
  assert.equal(context.localBooks[0].title, 'Updated');
  assert.equal(context.viewRefreshes, 1);
  assert.equal(context.openLibrarySyncDialog.open, true);
  assert.equal(context.openLibrarySyncMessage.textContent, 'Up to date.');
  assert.equal(context.openLibrarySyncSubmit.disabled, false);
  assert.equal(context.status, '');
});

test('sync replaces stale author and missing cover without losing personal metadata', async () => {
  const saved = {
    ...book, editionKey: '/books/OL1M', author: 'Old author', rating: 5,
    editionHeroImage: null,
  };
  const incoming = {
    ...book, editionKey: '/books/OL1M', author: 'Work author',
    editionHeroImage: 'https://archive.org/services/img/example',
  };
  const { context, sync } = setup([saved], [incoming]);
  await sync();
  assert.equal(context.localBooks[0].author, 'Work author');
  assert.equal(context.localBooks[0].editionHeroImage, 'https://archive.org/services/img/example');
  assert.equal(context.localBooks[0].rating, 5);
  assert.equal(context.localBooks[0].status, 'Read');
  assert.equal(context.viewRefreshes, 1);
});

test('sync retains the local shelf date but uses the logged date for remote moves', async () => {
  const { context, sync } = setup([book], [{ ...book, dateAdded: 500 }]);
  await sync();
  assert.equal(context.localBooks[0].dateAdded, 1);

  const moved = setup([book], [{ ...book, status: 'Reading', dateAdded: 500 }]);
  await moved.sync();
  assert.equal(moved.context.localBooks[0].status, 'Reading');
  assert.equal(moved.context.localBooks[0].dateAdded, 500);
});

test('sync keeps a local-only book’s date when it becomes synced on the same shelf', async () => {
  const { openLibrarySyncUsername, openLibraryRemoved, ...localBook } = book;
  const { context, sync } = setup([localBook], [{ ...book, dateAdded: 500 }]);
  await sync();
  assert.equal(context.localBooks.length, 1);
  assert.equal(context.localBooks[0].dateAdded, 1);
});

test('unchanged sync finishes without redrawing or closing the dialog', async () => {
  const { context, sync } = setup([book]);
  await sync();
  assert.equal(context.viewRefreshes, 0);
  assert.equal(context.openLibrarySyncDialog.open, true);
  assert.equal(context.openLibrarySyncMessage.textContent, 'Up to date.');
});

test('background sync does not reopen a dialog the user has closed', async () => {
  const { context, sync } = setup([book], [{ ...book, title: 'Updated' }]);
  context.openLibrarySyncDialog.open = false;
  await sync({ quiet: true });
  assert.equal(context.openLibrarySyncDialog.open, false);
  assert.equal(context.viewRefreshes, 1);
  assert.equal(context.warning, '');
});

test('malformed sync keeps saved books and shows an error instead of success', async () => {
  const { context, sync } = setup([book], null);
  await sync();
  assert.equal(context.localBooks[0].title, 'Original');
  assert.equal(context.viewRefreshes, 0);
  assert.match(context.openLibrarySyncMessage.textContent, /incomplete sync response/);
  assert.equal(context.openLibrarySyncSubmit.disabled, false);
});

test('incomplete shelves keep existing books and show a warning', async () => {
  const { context, sync } = setup([book], [], [{ status: 'Read' }]);
  await sync();
  assert.equal(context.localBooks.length, 1);
  assert.match(context.openLibrarySyncMessage.textContent, /older synced books were kept/);
  assert.match(context.warning, /older synced books were kept/);
});

test('background failure is visible without opening a modal or losing books', async () => {
  const { context, sync } = setup([book], null);
  context.openLibrarySyncDialog.open = false;
  await sync({ quiet: true });
  assert.equal(context.openLibrarySyncDialog.open, false);
  assert.equal(context.localBooks[0].title, 'Original');
  assert.match(context.warning, /incomplete sync response/);
  assert.equal(context.status, context.warning);
});

test('a shelf move and rating made during the pull survive stale results', async () => {
  const { context, sync } = setup([book]);
  await sync({ quiet: true }, (ctx) => {
    ctx.localBooks[0].status = 'Reading';
    ctx.localBooks[0].rating = 5;
  });
  assert.equal(context.localBooks[0].status, 'Reading');
  assert.equal(context.localBooks[0].rating, 5);
});

test('removing a book during the pull does not resurrect it', async () => {
  const { context, sync } = setup([book]);
  await sync({ quiet: true }, (ctx) => { ctx.localBooks = []; });
  assert.equal(context.localBooks.length, 0);
});

test('adding a book during the pull preserves the addition', async () => {
  const { context, sync } = setup([book]);
  await sync({ quiet: true }, (ctx) => {
    ctx.localBooks.push({ key: '/works/OL2W', title: 'New', status: 'Read' });
  });
  assert.equal(context.localBooks.length, 2);
  assert.ok(context.localBooks.some((saved) => saved.title === 'New'));
});

test('a disconnected or switched account discards an in-flight pull', async () => {
  for (const change of [
    (ctx) => { ctx.websiteAccountGeneration++; },
    (ctx) => { ctx.getOpenLibraryPushUser = () => null; },
  ]) {
    const { context, sync } = setup([book], [{ ...book, title: 'Stale' }]);
    await sync({ quiet: true }, change);
    assert.equal(context.localBooks[0].title, 'Original');
    assert.equal(context.viewRefreshes, 0);
  }
});
