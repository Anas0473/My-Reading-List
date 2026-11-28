import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const page = readFileSync(new URL('../src/pages/index.astro', import.meta.url), 'utf8')
  + readFileSync(new URL('../src/scripts/library-page.ts', import.meta.url), 'utf8');
const start = page.indexOf('type ShelfUndoAction =');
const end = page.indexOf('window.addEventListener("library:book-removed"', start);
assert.ok(start >= 0 && end > start);
const script = ts.transpile(page.slice(start, end), { target: ts.ScriptTarget.ES2022 });

function setup(books) {
  const handlers = new Map();
  class Element {
    children = [];
    listeners = new Map();
    dataset = {};
    appendChild(child) { this.children.push(child); return child; }
    replaceChildren(...children) { this.children = children; }
    setAttribute() {}
    addEventListener(type, handler) { this.listeners.set(type, handler); }
    click() { this.listeners.get('click')?.(); }
    remove() {}
    closest() { return null; }
    querySelector(selector) { return selector === 'button' ? this.children.find((child) => child.type === 'button') : null; }
  }
  const body = new Element();
  let persisted;
  const context = vm.createContext({
    localBooks: structuredClone(books),
    Date: class extends Date { static now() { return 1000; } },
    document: {
      body,
      createElement: () => new Element(),
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener() {},
    },
    window: {
      addEventListener: (type, handler) => handlers.set(type, handler),
      setTimeout: () => 1,
      clearTimeout() {},
    },
    shelfDefinitions: ['Plan to Read', 'Reading', 'Read'].map((status) => ({ status, label: status })),
    isShelfStatus: (status) => ['Plan to Read', 'Reading', 'Read'].includes(status),
    isSameBook: (a, b) => a.key === b.key,
    isLocalOnlyEdition: () => false,
    persistLocalBooks() { persisted = structuredClone(context.localBooks); },
    removeMatchingContentBooks() {},
    renderLocalBook() {},
    updateShelfCounts() {},
    panelRefreshers: new Map(),
  });
  vm.runInContext(script, context);
  return {
    context,
    move(book, status, undoBatchId = '') {
      handlers.get('library:book-shelf-changed')({ detail: { ...book, status, undoBatchId } });
    },
    undo() { body.children[0].children.at(-1).querySelector('button').click(); },
    saved() { return persisted; },
    order(status) {
      return [...context.localBooks].filter((book) => book.status === status)
        .sort((a, b) => b.dateAdded - a.dateAdded).map((book) => book.key);
    },
  };
}

test('moving an old book puts it first, and undo restores its previous position and date', () => {
  const old = { key: 'old', title: 'Old', status: 'Plan to Read', dateAdded: 10, rating: 4 };
  const h = setup([
    old,
    { key: 'newer', title: 'Newer', status: 'Plan to Read', dateAdded: 20 },
    { key: 'read', title: 'Read', status: 'Read', dateAdded: 1000 },
  ]);
  h.move(old, 'Read');
  assert.deepEqual(h.order('Read'), ['old', 'read']);
  assert.equal(h.saved().find((book) => book.key === 'old').dateAdded, 1001);
  h.undo();
  assert.deepEqual(h.order('Plan to Read'), ['newer', 'old']);
  assert.equal(h.saved().find((book) => book.key === 'old').dateAdded, 10);
  assert.equal(h.saved().find((book) => book.key === 'old').rating, 4);
});

test('batch moves restore each original date and selecting the current shelf keeps the date', () => {
  const first = { key: 'first', title: 'First', status: 'Reading', dateAdded: 5 };
  const second = { key: 'second', title: 'Second', status: 'Reading', dateAdded: 8 };
  const h = setup([first, second, { key: 'other', title: 'Other', status: 'Read', dateAdded: 20 }]);
  h.move(first, 'Reading');
  assert.equal(h.saved()[0].dateAdded, 5);
  h.move(first, 'Read', 'batch');
  h.move(second, 'Read', 'batch');
  assert.deepEqual(h.order('Read'), ['second', 'first', 'other']);
  h.undo();
  assert.deepEqual(h.order('Reading'), ['second', 'first']);
  assert.deepEqual(h.saved().map((book) => book.dateAdded), [5, 8, 20]);
});
