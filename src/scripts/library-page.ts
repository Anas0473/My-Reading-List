// Browser script for pages/index.astro, moved out of the .astro file unchanged.

import { createBookRating, isBookRating } from "../lib/book-rating";
import { normalizeSearchText } from "../lib/search-text";
import { mergeOpenLibraryImport } from "../lib/openlibrary-import";
import { preserveOpenLibraryEdits } from "../lib/openlibrary-sync";
import { createCloudLibraryClient } from "../lib/cloud-library-client";
import { cachedCoverUrl } from "../lib/cover-url";
import { keepTypingFocus } from "../lib/keep-typing-focus";
import { googleReconnectRequired } from "../lib/google-connection";
import { reconnectGoogle } from "../lib/reconnect-google";
import { $clerkStore } from "@clerk/astro/client";
import { createSyncBookIndex } from "../lib/sync-book-index";
import {
  diffShelves,
  isLocalOnlyEdition,
  mergePendingChanges,
  shelfSnapshot,
  workIdOf,
  type ShelfChange,
} from "../lib/openlibrary-push";

const buttons = document.querySelectorAll(
  ".category-btn, .mobile-nav-button",
);
const panels = document.querySelectorAll(".category-panel");
const backToTopButton = document.querySelector<HTMLButtonElement>(
  ".shelf-jump-button",
);
const savedBooksKey = "my-book-library:books";
const legacySavedBooksKey = "my-book-library:plan-to-read";
const openLibraryUsernameKey = "my-book-library:openlibrary-username";
// v2 forces one re-sync so earlier synced books get their real Open Library dates.
const openLibraryLastSyncKey = "my-book-library:openlibrary-last-sync-v2";
localStorage.removeItem("my-book-library:openlibrary-last-sync");
const openLibraryLastSyncResultKey = "my-book-library:openlibrary-last-sync-result";
const openLibrarySyncButton = document.getElementById("open-library-sync-button") as HTMLButtonElement;
const accountDialog = document.getElementById("website-account") as HTMLDialogElement;
const accountButton = document.getElementById("account-button") as HTMLButtonElement;
const accountButtonLabel = document.getElementById("account-button-label") as HTMLElement;
const mobileAccountButton = document.getElementById("mobile-account-button") as HTMLButtonElement;
const accountSummary = document.getElementById("account-summary") as HTMLElement;
const openLibrarySyncButtonSignedIn = document.getElementById("open-library-sync-button-signed-in") as HTMLButtonElement;
let websiteUserName: string | null = null;
let websiteUserImage: string | null = null;
let websiteGoogleReconnectRequired = false;
let googleReconnectRunning = false;
const googleReconnectStatus = document.getElementById("google-reconnect-status") as HTMLParagraphElement;
window.addEventListener("pageshow", () => {
  if (!googleReconnectRunning) googleReconnectStatus.hidden = true;
});
const accountAvatarImage = document.getElementById("account-avatar-image") as HTMLImageElement;
const accountAvatarFallback = document.getElementById("account-avatar-fallback") as HTMLElement;
const accountButtonStatus = document.getElementById("account-button-status") as HTMLElement;
accountAvatarImage.addEventListener("error", () => {
  accountAvatarImage.hidden = true;
  accountAvatarFallback.hidden = false;
});
// undefined until Clerk loads; the server-rendered state is used until then.
let websiteUserId: string | null | undefined;
const openLibrarySyncStatus = document.getElementById("open-library-sync-status") as HTMLElement;
const openLibrarySyncDialog = document.getElementById("open-library-sync-dialog") as HTMLDialogElement;
const openLibrarySyncForm = document.getElementById("open-library-sync-form") as HTMLFormElement;
const openLibrarySyncMessage = document.getElementById("open-library-sync-message") as HTMLElement;
const cloudLibraryStatus = document.getElementById("cloud-library-status") as HTMLElement;
let cloudReauthenticationRequired = false;
let cloudLibrary: ReturnType<typeof createCloudLibraryClient> | null = null;
let websiteOwner: string | null = null;
let websiteAccountGeneration = 0;
let pendingOpenLibraryDisconnectOwner: string | null = null;
let websiteAccountCheck: Promise<void> = Promise.resolve();
const openLibrarySyncSubmit = document.getElementById("open-library-sync-submit") as HTMLButtonElement;
const openLibrarySyncCancel = document.getElementById("open-library-sync-cancel") as HTMLButtonElement;
const openLibraryLoginFields = document.getElementById("open-library-login-fields") as HTMLElement;
const openLibraryLoggedIn = document.getElementById("open-library-logged-in") as HTMLElement;
const openLibraryLoggedInText = document.getElementById("open-library-logged-in-text") as HTMLElement;
const openLibrarySyncTitle = document.getElementById("open-library-sync-title") as HTMLElement;
const openLibraryEmailInput = document.getElementById("open-library-email") as HTMLInputElement;
const openLibraryPasswordInput = document.getElementById("open-library-password") as HTMLInputElement;
const openLibraryLogoutButton = document.getElementById("open-library-logout") as HTMLButtonElement;
const openLibraryAccountMessage = openLibrarySyncMessage;
const openLibraryPasswordFields = document.getElementById("open-library-password-fields") as HTMLElement;
const openLibraryKeyFields = document.getElementById("open-library-key-fields") as HTMLElement;
const openLibraryAccessKeyInput = document.getElementById("open-library-access-key") as HTMLInputElement;
const openLibrarySecretKeyInput = document.getElementById("open-library-secret-key") as HTMLInputElement;
const openLibraryMethodToggle = document.getElementById("open-library-method-toggle") as HTMLButtonElement;
const openLibraryLoginMethodKey = "my-book-library:openlibrary-login-method";
const shelfDefinitions = [
  { id: "plan-to-read", status: "Plan to Read", label: "Plan to Read" },
  { id: "reading", status: "Reading", label: "Reading" },
  { id: "read", status: "Read", label: "Read" },
];
const serverShelfCounts = new Map<string, number>();
const panelRefreshers = new Map<string, () => void>();
const panelLanguageLoaders = new Map<string, () => void>();
const editionLanguageCacheKey = "my-book-library:edition-languages";
// Which saved editions can be read on Open Library; rechecked after a week.
const readableEditionCacheKey = "my-book-library:readable-editions";
const readableEditionMaxAge = 7 * 24 * 60 * 60 * 1000;
let readableEditionCache: Record<string, { readable: boolean; checkedAt: number }> = {};
try {
  readableEditionCache = JSON.parse(localStorage.getItem(readableEditionCacheKey) || "{}") || {};
} catch {}
let readableEditionLoad: Promise<boolean> | null = null;
function cachedReadability(editionId: string) {
  const entry = readableEditionCache[editionId];
  return entry && Date.now() - entry.checkedAt < readableEditionMaxAge ? entry.readable : null;
}
// Resolves to false when Open Library could not be reached.
async function loadReadableEditions(editionIds: string[]) {
  if (readableEditionLoad) await readableEditionLoad;
  const missing = [...new Set(editionIds)].filter((id) => id && cachedReadability(id) === null);
  if (!missing.length) return true;
  readableEditionLoad = (async () => {
    try {
      for (let offset = 0; offset < missing.length; offset += 200) {
        const batch = missing.slice(offset, offset + 200);
        const response = await fetch("/api/readable-editions.json", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ editionKeys: batch }),
        });
        if (!response.ok) return false;
        const data = await response.json();
        const readable = new Set<string>(data.readable || []);
        const checkedAt = Date.now();
        batch.forEach((id) => {
          readableEditionCache[id] = { readable: readable.has(id), checkedAt };
        });
        localStorage.setItem(readableEditionCacheKey, JSON.stringify(readableEditionCache));
      }
      return true;
    } catch {
      return false;
    } finally {
      readableEditionLoad = null;
    }
  })();
  return readableEditionLoad;
}
function normalizeEditionId(value: string) {
  return String(value || "").match(/OL\d+M/i)?.[0].toUpperCase() || "";
}
const detailLanguageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
const customDetailLanguageNames: Record<string, string> = {
  cpf: "French-based Creole", mul: "Multiple languages", tib: "Tibetan", tlh: "Klingon",
  zxx: "No linguistic content",
};
function getDetailLanguageName(value: string) {
  const code = String(value || "").trim().toLowerCase();
  if (!code || ["und", "unknown", "unknown language"].includes(code)) return "Unknown";
  if (customDetailLanguageNames[code]) return customDetailLanguageNames[code];
  try {
    return detailLanguageNames.of(code) || value;
  } catch {
    return value;
  }
}
function isKnownEditionLanguage(value: unknown): value is string {
  return typeof value === "string" && Boolean(value.trim()) && value.trim().toLowerCase() !== "unknown";
}
let editionLanguageCache: Record<string, string> = {};
try {
  const cachedLanguages = JSON.parse(localStorage.getItem(editionLanguageCacheKey) || "{}");
  if (cachedLanguages && typeof cachedLanguages === "object") {
    editionLanguageCache = Object.fromEntries(
      Object.entries(cachedLanguages).filter(([, language]) => isKnownEditionLanguage(language)),
    ) as Record<string, string>;
  }
  localStorage.setItem(editionLanguageCacheKey, JSON.stringify(editionLanguageCache));
} catch {
  editionLanguageCache = {};
}
let languageLoadPromise: Promise<void> | null = null;
let lastLanguageLoadAt = 0;

const previousSyncWarning = localStorage.getItem(openLibraryLastSyncResultKey) || "";
if (/books were not returned by Open Library/.test(previousSyncWarning)) {
  localStorage.removeItem(openLibraryLastSyncResultKey);
}

shelfDefinitions.forEach(({ id }) => {
  serverShelfCounts.set(
    id,
    Number(document.querySelector(`[data-target="${id}"] .category-count`)?.textContent || "0"),
  );
});

function isShelfStatus(status: string) {
  return shelfDefinitions.some((shelf) => shelf.status === status);
}

try {
  const storedBooks = localStorage.getItem(savedBooksKey);
  if (storedBooks !== null) {
    const parsedBooks = JSON.parse(storedBooks);
    var localBooks: any[] = Array.isArray(parsedBooks) ? parsedBooks : [];
  } else {
    const legacyBooks = JSON.parse(localStorage.getItem(legacySavedBooksKey) || "[]");
    var localBooks: any[] = Array.isArray(legacyBooks)
      ? legacyBooks.map((book: any) => ({ ...book, status: book.status || "Plan to Read" }))
      : [];
    localStorage.setItem(savedBooksKey, JSON.stringify(localBooks));
    localStorage.removeItem(legacySavedBooksKey);
  }
} catch {
  var localBooks: any[] = [];
}

const existingAddedTimestamps = localBooks
  .map((book) => Number(book.dateAdded))
  .filter((dateAdded) => Number.isFinite(dateAdded) && dateAdded > 0);
const legacyDateBase = (existingAddedTimestamps.length > 0
  ? Math.min(...existingAddedTimestamps)
  : Date.now()) - localBooks.length - 1;
let migratedAddedDates = false;
localBooks.forEach((book, index) => {
  if (Number.isFinite(Number(book.dateAdded)) && Number(book.dateAdded) > 0) return;
  book.dateAdded = legacyDateBase + index;
  migratedAddedDates = true;
});
if (migratedAddedDates) {
  localStorage.setItem(savedBooksKey, JSON.stringify(localBooks));
}

function getBookIdentity(book: any) {
  return book.editionKey || book.key || book.isbn || `${book.title}:${book.author}`;
}

function isSameBook(first: any, second: any) {
  if (first.editionKey || second.editionKey) {
    return Boolean(first.editionKey && second.editionKey && first.editionKey === second.editionKey);
  }
  if (first.workKey && second.workKey && first.workKey === second.workKey) return true;
  if (first.workKey && first.workKey === second.key) return true;
  if (second.workKey && second.workKey === first.key) return true;
  if (first.key && second.key && first.key === second.key) return true;

  const normalize = (value: string) => String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  const firstIsbn = normalize(first.isbn);
  const secondIsbn = normalize(second.isbn);

  if (firstIsbn && secondIsbn && firstIsbn === secondIsbn) return true;

  const firstTitle = normalize(first.title);
  const secondTitle = normalize(second.title);
  const firstAuthors = String(first.author || "")
    .split(/,|&|\band\b/i)
    .map(normalize)
    .filter(Boolean);
  const secondAuthors = String(second.author || "")
    .split(/,|&|\band\b/i)
    .map(normalize)
    .filter(Boolean);

  return Boolean(
    firstTitle &&
    firstTitle === secondTitle &&
    firstAuthors.some((author) => secondAuthors.includes(author)),
  );
}

function removeMatchingContentBooks(
  book: any,
  cards = document.querySelectorAll<HTMLElement>("[data-content-book]"),
) {
  cards.forEach((card) => {
    if (!card.isConnected) return;
    const contentBook = {
      title: card.dataset.title,
      author: card.dataset.author,
      isbn: card.dataset.isbn,
    };
    if (!isSameBook(book, contentBook)) return;

    const oldShelf = shelfDefinitions.find((shelf) => shelf.status === card.dataset.status);
    if (oldShelf) {
      serverShelfCounts.set(
        oldShelf.id,
        Math.max(0, (serverShelfCounts.get(oldShelf.id) || 0) - 1),
      );
    }
    card.remove();
  });
}

function createShelfControl(book: any) {
  const control = document.createElement("div");
  control.className = "shelf-control is-saved";

  const currentShelf = shelfDefinitions.find((shelf) => shelf.status === book.status)
    || shelfDefinitions[0];
  const primaryButton = document.createElement("button");
  primaryButton.type = "button";
  primaryButton.className = "shelf-primary";
  primaryButton.textContent = `✓ ${currentShelf.label}`;
  primaryButton.title = "Remove from My Lists";
  primaryButton.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("library:book-removed", { detail: book }));
  });

  const toggleButton = document.createElement("button");
  toggleButton.type = "button";
  toggleButton.className = "shelf-toggle";
  toggleButton.setAttribute("aria-label", "Choose a reading list");
  toggleButton.setAttribute("aria-haspopup", "menu");
  toggleButton.setAttribute("aria-expanded", "false");
  toggleButton.textContent = "▾";

  const menu = document.createElement("div");
  menu.className = "shelf-menu";
  menu.setAttribute("role", "menu");
  menu.hidden = true;

  function toggleShelfMenu() {
    const shouldOpen = menu.hidden;
    document.querySelectorAll<HTMLElement>(".shelf-menu").forEach((openMenu) => {
      openMenu.hidden = true;
    });
    document.querySelectorAll<HTMLButtonElement>(".shelf-toggle").forEach((toggle) => {
      toggle.setAttribute("aria-expanded", "false");
    });
    menu.hidden = !shouldOpen;
    toggleButton.setAttribute("aria-expanded", String(shouldOpen));
  }

  toggleButton.addEventListener("click", toggleShelfMenu);
  shelfDefinitions.forEach((shelf) => {
    const option = document.createElement("button");
    option.type = "button";
    option.setAttribute("role", "menuitem");
    option.dataset.status = shelf.status;
    option.textContent = shelf.label;
    if (shelf.status === book.status) option.setAttribute("aria-current", "true");
    option.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("library:book-shelf-changed", {
        detail: { ...book, status: shelf.status },
      }));
    });
    menu.appendChild(option);
  });

  const divider = document.createElement("div");
  divider.className = "shelf-menu-divider";
  divider.setAttribute("role", "separator");

  const removeOption = document.createElement("button");
  removeOption.type = "button";
  removeOption.setAttribute("role", "menuitem");
  removeOption.dataset.action = "remove";
  removeOption.textContent = "Delete from My Lists";
  removeOption.addEventListener("click", () => {
    window.dispatchEvent(new CustomEvent("library:book-removed", { detail: book }));
  });

  menu.append(divider, removeOption);

  control.append(primaryButton, toggleButton, menu);
  return control;
}

function appendAuthorLinks(container: HTMLElement, authorValue: string) {
  const author = document.createElement("span");
  author.className = "author-text";
  if (!authorValue || authorValue.trim().toLowerCase() === "unknown author") {
    author.textContent = "Unknown Author";
    container.appendChild(author);
    return;
  }
  const authors = String(authorValue || "Unknown Author")
    .split(/\s*(?:,|&|\band\b)\s*/i)
    .map((name) => name.trim())
    .filter(Boolean);

  authors.forEach((name, index) => {
    if (index > 0) author.appendChild(document.createTextNode(", "));
    if (name.toLowerCase() === "unknown author") {
      author.appendChild(document.createTextNode("Unknown Author"));
      return;
    }
    const link = document.createElement("a");
    link.href = `?panel=search-db&query=${encodeURIComponent(name)}&author=1&author_exact=1`;
    link.className = "author-search-link";
    link.dataset.authorQuery = name;
    link.dataset.authorExact = "true";
    link.textContent = name;
    author.appendChild(link);
  });

  container.appendChild(author);
}

function renderLocalBook(book: any, target?: DocumentFragment) {
  if (!book?.title || !isShelfStatus(book.status)) return;
  const shelf = shelfDefinitions.find((item) => item.status === book.status)!;
  const panel = document.getElementById(shelf.id);
  const grid = panel?.querySelector<HTMLElement>(".cards-grid");
  if (!grid) return;

  const card = document.createElement("article");
  card.className = "card local-book-card";
  card.dataset.localBookKey = String(getBookIdentity(book));
  card.dataset.bookKey = String(book.key || "");
  card.dataset.workKey = String(book.workKey || "");
  card.dataset.editionKey = String(book.editionKey || "");
  card.dataset.isbn = String(book.isbn || "");
  card.dataset.publisher = String(book.publisher || "");
  card.dataset.title = String(book.title).toLowerCase();
  card.dataset.subtitle = String(book.subtitle || "").toLowerCase();
  card.dataset.author = String(book.author || "").toLowerCase();
  card.dataset.year = String(parseInt(String(book.pubDate), 10) || 0);
  card.dataset.dateAdded = String(Number(book.dateAdded) || "");
  const cachedLanguage = editionLanguageCache[normalizeEditionId(book.editionKey)];
  const bookLanguage = [book.editionLanguage, book.language, cachedLanguage]
    .find((language) => isKnownEditionLanguage(language));
  card.dataset.language = String(bookLanguage || "").toLowerCase();

  const selectionLabel = document.createElement("label");
  selectionLabel.className = "local-book-select";
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.className = "local-book-checkbox";
  checkbox.setAttribute("aria-label", `Select ${book.title}`);
  selectionLabel.append(checkbox, document.createTextNode("Select book"));
  card.appendChild(selectionLabel);

  const details = document.createElement("div");
  details.className = "local-book-details";
  const fallbackImage = cachedCoverUrl(book.heroImage);
  const selectedEditionImage = cachedCoverUrl(book.editionHeroImage);
  if (selectedEditionImage || fallbackImage) {
    const image = document.createElement("img");
    image.src = selectedEditionImage || fallbackImage;
    image.alt = book.title;
    image.className = "cover-img";
    image.referrerPolicy = "no-referrer";
    image.loading = "lazy";
    image.decoding = "async";
    if (selectedEditionImage && fallbackImage) {
      image.addEventListener("error", () => {
        image.src = fallbackImage;
      }, { once: true });
    }
    details.appendChild(image);
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "cover-placeholder";
    placeholder.textContent = "NO IMAGE AVAILABLE";
    details.appendChild(placeholder);
  }

  const title = document.createElement("h4");
  title.textContent = book.title;
  details.appendChild(title);

  if (book.subtitle) {
    const subtitle = document.createElement("p");
    subtitle.className = "subtitle-text";
    subtitle.textContent = book.subtitle;
    details.appendChild(subtitle);
  }

  appendAuthorLinks(details, book.author || "Unknown Author");
  if (book.pubDate) {
    const pubDate = document.createElement("p");
    pubDate.className = "pub-date-text";
    pubDate.textContent = `Published: ${book.pubDate}`;
    details.appendChild(pubDate);
  }
  const selectedEditionId = normalizeEditionId(book.editionKey || "");
  const editionUrl = book.editionUrl || (selectedEditionId
    ? `https://openlibrary.org/books/${selectedEditionId}`
    : "");
  const workId = String(book.workKey || book.key || "").match(/OL\d+W/i)?.[0];
  const openLibraryUrl = editionUrl || (workId
    ? `https://openlibrary.org/works/${workId}`
    : "");
  if (openLibraryUrl) {
    const editionLink = document.createElement("p");
    editionLink.className = "edition-link-text";
    const link = document.createElement("a");
    link.href = openLibraryUrl;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open selected edition";
    editionLink.appendChild(link);
    details.appendChild(editionLink);
  }
  const editionButton = document.createElement("button");
  editionButton.type = "button";
  editionButton.className = "edition-button category-edition-button";
  editionButton.dataset.title = book.title;
  editionButton.dataset.author = book.author || "";
  editionButton.dataset.work = book.workKey || "";
  editionButton.dataset.editionKey = book.editionKey || "";
  editionButton.dataset.editionCount = String(Number(book.editionCount) || 0);
  editionButton.dataset.editionLanguage = book.editionLanguage || "";
  editionButton.dataset.status = book.status || "";
  editionButton.dataset.heroImage = book.heroImage || "";
  editionButton.textContent = `Browse editions${book.editionCount ? ` (${book.editionCount})` : ""}`;
  details.appendChild(editionButton);
  if (book.openLibraryLocalOnly && isLocalOnlyEdition(book, localBooks)) {
    const removedNotice = document.createElement("span");
    removedNotice.className = "open-library-removed";
    removedNotice.textContent = "Extra edition, only on this site";
    details.appendChild(removedNotice);
  }

  if (book.status === "Read" && isBookRating(book.rating)) {
    const rating = document.createElement("button");
    rating.type = "button";
    rating.className = "saved-book-rating";
    rating.title = "View book details";
    rating.textContent = "\u2605".repeat(book.rating) + "\u2606".repeat(5 - book.rating);
    rating.setAttribute("aria-label", `Your rating: ${book.rating} out of 5 stars. View book details`);
    details.appendChild(rating);
  }

  card.appendChild(details);
  card.appendChild(createShelfControl(book));
  (target || grid).appendChild(card);
}

function appendLibraryCards() {
  const shelfCards = new Map<string, DocumentFragment>();
  shelfDefinitions.forEach((shelf) => {
    shelfCards.set(shelf.status, document.createDocumentFragment());
  });
  const contentCards = document.querySelectorAll<HTMLElement>("[data-content-book]");
  localBooks.forEach((book) => {
    if (contentCards.length) removeMatchingContentBooks(book, contentCards);
    renderLocalBook(book, shelfCards.get(book.status));
  });
  shelfDefinitions.forEach((shelf) => {
    document.getElementById(shelf.id)?.querySelector(".cards-grid")
      ?.appendChild(shelfCards.get(shelf.status)!);
  });
}

appendLibraryCards();

function updateShelfCounts() {
  shelfDefinitions.forEach(({ id, status }) => {
    const localCount = localBooks.filter((book) => book.status === status).length;
    document
      .querySelectorAll<HTMLElement>(`[data-target="${id}"] .category-count`)
      .forEach((count) => {
        count.textContent = String((serverShelfCounts.get(id) || 0) + localCount);
      });

    const panel = document.getElementById(id);
    const emptyMessage = panel?.querySelector<HTMLElement>(".empty-msg:not(.no-match-msg)");
    if (emptyMessage) {
      emptyMessage.style.display = (serverShelfCounts.get(id) || 0) + localCount > 0
        ? "none"
        : "";
    }

    const batchControls = panel?.querySelector<HTMLElement>(".batch-controls");
    if (batchControls) batchControls.hidden = localCount === 0;
  });
}

updateShelfCounts();

const openLibraryPushUserKey = "my-book-library:openlibrary-push-user";
let verifiedOpenLibraryUser: string | null = null;
const openLibraryPendingKey = "my-book-library:openlibrary-pending";
const openLibraryLoggedInSyncInterval = 15 * 60 * 1000;
let openLibraryShelfSnapshot = shelfSnapshot(localBooks);
let openLibraryFlush: Promise<void> | null = null;
let openLibraryRetryTimer = 0;
// Open Library is checked on opening only if the last sync is older than 15 minutes.
function openLibrarySyncDue() {
  const lastSync = Number(localStorage.getItem(openLibraryLastSyncKey) || 0);
  return Date.now() - lastSync > openLibraryLoggedInSyncInterval;
}
// Until the first syncs after opening the site finish, the sidebar says it's syncing.
let openLibraryStartupSyncPending = (Boolean(localStorage.getItem(openLibraryPushUserKey)) && openLibrarySyncDue())
  || accountButton.dataset.initialSignedIn === "true";
let openLibrarySyncRunning = false;
let cloudSyncRunning = false;
// Explicit sign-in and sync dialogs stay locked until the request settles.
let openLibrarySyncLocked = false;

function refreshLibraryView() {
  document.querySelectorAll("[data-local-book-key]").forEach((card) => card.remove());
  appendLibraryCards();
  updateShelfCounts();
  panelRefreshers.forEach((refreshPanel) => refreshPanel());
  syncShelfControls();
  window.dispatchEvent(new Event("library:cloud-updated"));
}

cloudLibrary = createCloudLibraryClient({
  storage: localStorage,
  getBooks: () => localBooks,
  accountChanged: () => {
    showOpenLibrarySyncWarning("");
    [...shelfUndoNotifications].forEach(dismissShelfUndoToast);
    window.dispatchEvent(new Event("library:exit-selection-mode"));
    document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach((dialog) => dialog.close());
  },
  setBooks: (books) => {
    localBooks = books;
    saveLocalBooksWithoutPush(false);
    refreshLibraryView();
  },
  message: (message) => {
    cloudLibraryStatus.hidden = !message;
    cloudLibraryStatus.textContent = message;
  },
  syncing: (busy) => {
    cloudSyncRunning = busy;
    updateAccountButton();
  },
});

async function checkWebsiteAccount() {
  const accountGeneration = websiteAccountGeneration;
  cloudLibrary?.disconnect();
  try {
    const response = await fetch("/api/website-account.json", {
      cache: "no-store", signal: AbortSignal.timeout(20000),
    });
    const data = await response.json();
    if (accountGeneration !== websiteAccountGeneration) return;
    if (!response.ok) throw new Error(data.error || "Could not check your library account.");
    if (typeof data.configured !== "boolean" || typeof data.signedIn !== "boolean" || typeof data.cloudConfigured !== "boolean"
      || (data.owner !== null && typeof data.owner !== "string")
      || (data.cloudOwner !== null && typeof data.cloudOwner !== "string")) {
      throw new Error("Your library account returned an invalid response. Device books were kept.");
    }
    const previousOwner = pendingOpenLibraryDisconnectOwner || localStorage.getItem("my-book-library:cloud-owner");
    if (previousOwner?.startsWith("clerk:") && previousOwner !== data.owner) {
      verifiedOpenLibraryUser = null;
      const pendingChanges = readPendingOpenLibraryChanges();
      if (pendingChanges.length) {
        localStorage.setItem(`my-book-library:openlibrary-pending-backup:${previousOwner}`,
          JSON.stringify({ username: localStorage.getItem(openLibraryPushUserKey), changes: pendingChanges }));
      }
      writePendingOpenLibraryChanges([]);
      const disconnect = await fetch("/api/openlibrary-account.json", { method: "DELETE" });
      if (!disconnect.ok) throw new Error("Could not disconnect the previous Open Library account. Please retry.");
      if (accountGeneration !== websiteAccountGeneration) return;
      pendingOpenLibraryDisconnectOwner = null;
      localStorage.removeItem(openLibraryPushUserKey);
      updateOpenLibraryAccountView();
      if (!data.owner) data.cloudOwner = null;
    }
    websiteOwner = data.owner;
    if (data.cloudOwner) {
      await cloudLibrary?.connect(data.cloudOwner, { sync: data.cloudConfigured });
      if (!data.cloudConfigured) {
        cloudLibraryStatus.textContent = "Cloud storage is not configured. Books are saved on this device.";
      }
    } else if (websiteOwner) {
      await cloudLibrary?.connect(websiteOwner, { sync: false });
      cloudLibraryStatus.textContent = "Signed in, but cloud storage is not configured. Books are saved on this device.";
    } else {
      cloudLibrary?.enterGuest();
      if (!data.configured) {
        cloudLibraryStatus.textContent = "Saved on this device. Account sign-in is not configured yet.";
      }
    }
  } catch (error) {
    cloudLibraryStatus.textContent = error instanceof Error ? error.message
      : "Account sync is unavailable. Your device books were kept.";
  }
  if (accountGeneration === websiteAccountGeneration) updateAccountButton();
}

function refreshWebsiteAccount() {
  websiteAccountCheck = websiteAccountCheck.then(checkWebsiteAccount);
  return websiteAccountCheck;
}

if (document.getElementById("website-account")?.dataset.configured === "true") {
  let observedUser: string | null | undefined;
  const profile = document.getElementById("website-profile") as HTMLButtonElement;
  const signOut = document.getElementById("website-sign-out") as HTMLButtonElement;
  const googleButton = document.getElementById("account-google") as HTMLButtonElement;
  const emailForm = document.getElementById("account-email-form") as HTMLFormElement;
  const emailInput = document.getElementById("account-email") as HTMLInputElement;
  const loadedClerk = () => {
    const clerk = $clerkStore.get();
    if (!clerk?.loaded) {
      cloudLibraryStatus.textContent = "Sign-in is still loading. Please try again shortly.";
      return null;
    }
    return clerk;
  };
  googleButton.addEventListener("click", async () => {
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    googleButton.disabled = true;
    try {
      // Clerk's authenticateWithRedirect drops oidcPrompt for Google, so create the sign-in directly
      // to make Google show its account chooser.
      const signIn = await clerk.client.signIn.create({
        strategy: "oauth_google",
        redirectUrl: clerk.buildUrlWithAuth(new URL("/sso-callback", location.origin).href),
        actionCompleteRedirectUrl: "/",
        oidcPrompt: "select_account",
      } as Parameters<typeof clerk.client.signIn.create>[0]);
      const googleUrl = signIn.firstFactorVerification.externalVerificationRedirectURL;
      if (!googleUrl) throw new Error("Could not start Google sign-in.");
      location.assign(googleUrl.href);
    } catch (error) {
      cloudLibraryStatus.textContent = error instanceof Error ? error.message : "Could not start Google sign-in.";
      googleButton.disabled = false;
    }
  });
  // Going back from Google restores this page from the browser cache with the button still disabled.
  window.addEventListener("pageshow", () => {
    googleButton.disabled = false;
  });
  // Email sign-in and sign-up run step by step inside the site's own popup.
  type AccountStep = "start" | "password" | "code" | "sign-up";
  type CodeMode = "first-factor" | "second-factor" | "sign-up";
  const accountFlow = document.getElementById("account-flow") as HTMLElement;
  const signedOutTitle = document.getElementById("account-signed-out-title") as HTMLElement;
  const footerText = document.getElementById("account-footer-text") as HTMLElement;
  const footerLink = document.getElementById("account-sign-up") as HTMLButtonElement;
  const passwordForm = document.getElementById("account-password-form") as HTMLFormElement;
  const passwordInput = document.getElementById("account-password") as HTMLInputElement;
  const codeForm = document.getElementById("account-code-form") as HTMLFormElement;
  const codeInput = document.getElementById("account-code") as HTMLInputElement;
  const codeMessage = document.getElementById("account-code-message") as HTMLElement;
  const signUpForm = document.getElementById("account-sign-up-form") as HTMLFormElement;
  const signUpEmail = document.getElementById("account-sign-up-email") as HTMLInputElement;
  const newPasswordInput = document.getElementById("account-new-password") as HTMLInputElement;
  const firstNameInput = document.getElementById("account-first-name") as HTMLInputElement;
  let accountEmail = "";
  let codeMode: CodeMode = "first-factor";
  let secondFactorEmailId: string | undefined;

  const stepTitles: Record<AccountStep, string> = {
    start: "Sign in to My Reading List",
    password: "Enter your password",
    code: "Check your email",
    "sign-up": "Create your account",
  };
  const showAccountStep = (step: AccountStep) => {
    accountFlow.dataset.step = step;
    accountFlow.querySelectorAll<HTMLElement>("[data-step-panel]").forEach((panel) => {
      panel.hidden = panel.dataset.stepPanel !== step;
    });
    accountFlow.querySelectorAll<HTMLElement>("[data-account-email]").forEach((element) => {
      element.textContent = accountEmail;
    });
    signedOutTitle.textContent = stepTitles[step];
    footerText.textContent = step === "sign-up" ? "Already have an account?" : "Don’t have an account?";
    footerLink.textContent = step === "sign-up" ? "Sign in" : "Sign up";
    (footerLink.closest("footer") as HTMLElement).style.display = step === "password" || step === "code" ? "none" : "";
    clearAccountErrors();
    const focusTarget = { start: emailInput, password: passwordInput, code: codeInput, "sign-up": firstNameInput.closest("[hidden]") ? signUpEmail : firstNameInput }[step];
    if (accountDialog.open) requestAnimationFrame(() => focusTarget.focus());
  };
  const clearAccountErrors = () => {
    accountFlow.querySelectorAll<HTMLElement>(".account-error").forEach((element) => {
      element.hidden = true;
      element.replaceChildren();
    });
    accountFlow.querySelectorAll("input").forEach((input) => input.removeAttribute("aria-invalid"));
  };
  const showAccountError = (form: HTMLFormElement, message: string, action?: { label: string; run: () => void }) => {
    const element = form.querySelector<HTMLElement>(".account-error");
    if (!element) return;
    element.textContent = message;
    if (action) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = action.label;
      button.addEventListener("click", action.run);
      element.append(button);
    }
    element.hidden = false;
    form.querySelector("input:not([type=hidden])")?.setAttribute("aria-invalid", "true");
  };
  const clerkErrorCode = (error: unknown) => (error as { errors?: { code?: string }[] })?.errors?.[0]?.code;
  const clerkErrorMessage = (error: unknown, fallback: string) => {
    const first = (error as { errors?: { longMessage?: string; message?: string }[] })?.errors?.[0];
    return first?.longMessage || first?.message || (error instanceof Error ? error.message : fallback);
  };
  const withBusyForm = async (form: HTMLFormElement, work: () => Promise<void>) => {
    const buttons = form.querySelectorAll<HTMLButtonElement>("button");
    buttons.forEach((button) => (button.disabled = true));
    try {
      await work();
    } finally {
      buttons.forEach((button) => (button.disabled = false));
    }
  };
  const finishAccountFlow = async (clerk: NonNullable<ReturnType<typeof loadedClerk>>, sessionId: string | null) => {
    await clerk.setActive({ session: sessionId });
    passwordInput.value = "";
    codeInput.value = "";
    newPasswordInput.value = "";
    showAccountStep("start");
  };
  const userAttributes = () => {
    const clerk = $clerkStore.get() as unknown as {
      __internal_environment?: { userSettings?: { attributes?: Record<string, { enabled?: boolean; required?: boolean }> } };
      __unstable__environment?: { userSettings?: { attributes?: Record<string, { enabled?: boolean; required?: boolean }> } };
    } | null;
    return (clerk?.__internal_environment ?? clerk?.__unstable__environment)?.userSettings?.attributes ?? {};
  };
  const openSignUpStep = (email = accountEmail || emailInput.value.trim()) => {
    const attributes = userAttributes();
    const passwordField = document.getElementById("account-new-password-field") as HTMLElement;
    const firstNameField = document.getElementById("account-first-name-field") as HTMLElement;
    passwordField.hidden = !attributes.password?.enabled;
    newPasswordInput.required = Boolean(attributes.password?.required);
    firstNameField.hidden = !attributes.first_name?.enabled;
    firstNameInput.required = Boolean(attributes.first_name?.required);
    (document.getElementById("account-first-name-optional") as HTMLElement).hidden = firstNameInput.required;
    signUpEmail.value = email;
    showAccountStep("sign-up");
  };
  const sendEmailCode = async (clerk: NonNullable<ReturnType<typeof loadedClerk>>, mode: CodeMode) => {
    const client = clerk.client!;
    if (mode === "sign-up") {
      await client.signUp.prepareEmailAddressVerification({ strategy: "email_code" });
    } else if (mode === "second-factor") {
      await client.signIn.prepareSecondFactor({ strategy: "email_code", emailAddressId: secondFactorEmailId } as Parameters<typeof client.signIn.prepareSecondFactor>[0]);
    } else {
      const factor = client.signIn.supportedFirstFactors?.find((item) => item.strategy === "email_code") as { emailAddressId?: string } | undefined;
      if (!factor?.emailAddressId) throw new Error("Email codes aren’t available for this account. Please use your password.");
      await client.signIn.prepareFirstFactor({ strategy: "email_code", emailAddressId: factor.emailAddressId });
    }
    codeMode = mode;
    codeMessage.textContent = mode === "second-factor"
      ? "This is a new device, so we sent a 6-digit code to your email to confirm it’s you."
      : "Enter the 6-digit code we sent to your email.";
  };
  // Clerk resets client.signIn once sign-in finishes, so use the resource returned by each attempt.
  type SignInResource = NonNullable<NonNullable<ReturnType<typeof loadedClerk>>["client"]>["signIn"];
  const handleSignInStatus = async (clerk: NonNullable<ReturnType<typeof loadedClerk>>, signIn: SignInResource, form: HTMLFormElement) => {
    if (signIn.status === "complete") {
      await finishAccountFlow(clerk, signIn.createdSessionId);
      return;
    }
    if (signIn.status === "needs_second_factor" || (signIn.status as string) === "needs_client_trust") {
      const factor = signIn.supportedSecondFactors?.find((item) => item.strategy === "email_code") as { emailAddressId?: string } | undefined;
      if (!factor) {
        showAccountError(form, "This account needs another verification step that isn’t supported here yet.");
        return;
      }
      secondFactorEmailId = factor.emailAddressId;
      await sendEmailCode(clerk, "second-factor");
      showAccountStep("code");
      return;
    }
    showAccountError(form, "Couldn’t finish signing in. Please try again.");
  };

  emailForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    const email = emailInput.value.trim();
    if (!emailInput.checkValidity() || !email) {
      showAccountError(emailForm, "Enter a valid email address.");
      return;
    }
    clearAccountErrors();
    void withBusyForm(emailForm, async () => {
      try {
        const signIn = await clerk.client!.signIn.create({ identifier: email });
        accountEmail = email;
        if (signIn.supportedFirstFactors?.some((factor) => factor.strategy === "password")) {
          showAccountStep("password");
        } else {
          await sendEmailCode(clerk, "first-factor");
          showAccountStep("code");
        }
      } catch (error) {
        if (clerkErrorCode(error) === "form_identifier_not_found") {
          accountEmail = email;
          showAccountError(emailForm, "Couldn’t find an account with this email.", { label: "Create one", run: () => openSignUpStep(email) });
        } else {
          showAccountError(emailForm, clerkErrorMessage(error, "Could not sign in. Please try again."));
        }
      }
    });
  });
  passwordForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    if (!passwordInput.value) {
      showAccountError(passwordForm, "Enter your password.");
      return;
    }
    clearAccountErrors();
    void withBusyForm(passwordForm, async () => {
      try {
        const signIn = await clerk.client!.signIn.attemptFirstFactor({ strategy: "password", password: passwordInput.value });
        await handleSignInStatus(clerk, signIn, passwordForm);
      } catch (error) {
        showAccountError(passwordForm, clerkErrorMessage(error, "Incorrect password. Please try again."));
      }
    });
  });
  document.getElementById("account-use-code")?.addEventListener("click", () => {
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    void withBusyForm(passwordForm, async () => {
      try {
        await sendEmailCode(clerk, "first-factor");
        showAccountStep("code");
      } catch (error) {
        showAccountError(passwordForm, clerkErrorMessage(error, "Could not send a code. Please try again."));
      }
    });
  });
  codeForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    const code = codeInput.value.replace(/\s/g, "");
    if (!/^\d{6}$/.test(code)) {
      showAccountError(codeForm, "Enter the 6-digit code from your email.");
      return;
    }
    clearAccountErrors();
    void withBusyForm(codeForm, async () => {
      try {
        const client = clerk.client!;
        if (codeMode === "sign-up") {
          const signUp = await client.signUp.attemptEmailAddressVerification({ code });
          if (signUp.status === "complete") await finishAccountFlow(clerk, signUp.createdSessionId);
          else showAccountError(codeForm, "Some account details are still missing. Please go back and fill them in.");
        } else if (codeMode === "second-factor") {
          const signIn = await client.signIn.attemptSecondFactor({ strategy: "email_code", code });
          await handleSignInStatus(clerk, signIn, codeForm);
        } else {
          const signIn = await client.signIn.attemptFirstFactor({ strategy: "email_code", code });
          await handleSignInStatus(clerk, signIn, codeForm);
        }
      } catch (error) {
        showAccountError(codeForm, clerkErrorMessage(error, "That code didn’t work. Please try again."));
      }
    });
  });
  codeInput.addEventListener("input", () => {
    if (/^\d{6}$/.test(codeInput.value.trim())) codeForm.requestSubmit();
  });
  document.getElementById("account-resend-code")?.addEventListener("click", () => {
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    void withBusyForm(codeForm, async () => {
      try {
        await sendEmailCode(clerk, codeMode);
        codeMessage.textContent = "We sent a new code. Check your email.";
      } catch (error) {
        showAccountError(codeForm, clerkErrorMessage(error, "Could not send a new code. Please try again."));
      }
    });
  });
  signUpForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const clerk = loadedClerk();
    if (!clerk?.client) return;
    const email = signUpEmail.value.trim();
    if (!signUpEmail.checkValidity() || !email) {
      showAccountError(signUpForm, "Enter a valid email address.");
      return;
    }
    if (newPasswordInput.required && newPasswordInput.value.length < 8) {
      showAccountError(signUpForm, "Your password must be at least 8 characters.");
      return;
    }
    if (firstNameInput.required && !firstNameInput.value.trim()) {
      showAccountError(signUpForm, "Enter your first name.");
      return;
    }
    clearAccountErrors();
    void withBusyForm(signUpForm, async () => {
      try {
        const details: { emailAddress: string; password?: string; firstName?: string } = { emailAddress: email };
        if (!newPasswordInput.closest("[hidden]") && newPasswordInput.value) details.password = newPasswordInput.value;
        if (!firstNameInput.closest("[hidden]") && firstNameInput.value.trim()) details.firstName = firstNameInput.value.trim();
        await clerk.client!.signUp.create(details);
        accountEmail = email;
        await sendEmailCode(clerk, "sign-up");
        showAccountStep("code");
      } catch (error) {
        if (clerkErrorCode(error) === "form_identifier_exists") {
          showAccountError(signUpForm, "This email already has an account.", {
            label: "Sign in",
            run: () => {
              emailInput.value = email;
              showAccountStep("start");
              emailForm.requestSubmit();
            },
          });
        } else {
          showAccountError(signUpForm, clerkErrorMessage(error, "Could not create your account. Please try again."));
        }
      }
    });
  });
  accountDialog.querySelectorAll<HTMLButtonElement>("[data-account-back]").forEach((button) => {
    button.addEventListener("click", () => {
      passwordInput.value = "";
      codeInput.value = "";
      showAccountStep(codeMode === "sign-up" && accountFlow.dataset.step === "code" ? "sign-up" : "start");
    });
  });
  footerLink.addEventListener("click", () => {
    if (accountFlow.dataset.step === "sign-up") showAccountStep("start");
    else openSignUpStep();
  });
  accountDialog.addEventListener("close", () => {
    passwordInput.value = "";
    codeInput.value = "";
    newPasswordInput.value = "";
    codeMode = "first-factor";
    showAccountStep("start");
  });
  profile.addEventListener("click", () => {
    const clerk = $clerkStore.get();
    if (!clerk?.loaded) {
      cloudLibraryStatus.textContent = "Account controls are still loading. Please try again shortly.";
      return;
    }
    accountDialog.close();
    try {
      clerk.openUserProfile();
    } catch (error) {
      cloudLibraryStatus.textContent = error instanceof Error ? error.message : "Could not open account settings. Please try again.";
      accountDialog.showModal();
    }
  });
  signOut.addEventListener("click", async () => {
    const clerk = $clerkStore.get();
    if (!clerk?.loaded) {
      cloudLibraryStatus.textContent = "Account controls are still loading. Please try again shortly.";
      return;
    }
    const message = "Sign out of your website account on this device? Your library and any unsynced changes will be kept in this browser for your next sign-in."
      + (verifiedOpenLibraryUser ? " Your connected Open Library account will also be disconnected on this device to protect your account." : "");
    if (!window.confirm(message)) return;
    signOut.disabled = true;
    try {
      await cloudLibrary?.sync();
      await clerk.signOut();
    } catch (error) {
      cloudLibraryStatus.textContent = error instanceof Error ? error.message : "Could not sign out. Please retry.";
    } finally {
      signOut.disabled = false;
    }
  });
  $clerkStore.subscribe((clerk) => {
    if (!clerk) return;
    clerk.addListener(({ user }) => {
      if (!clerk.loaded) return;
      const userId = user?.id || null;
      websiteUserId = userId;
      websiteUserName = user?.firstName || user?.username || null;
      websiteUserImage = user?.imageUrl || null;
      websiteGoogleReconnectRequired = googleReconnectRequired(user?.externalAccounts);
      updateAccountButton();
      if (!userId) clerk.closeUserProfile();
      if (observedUser === undefined) {
        observedUser = userId;
        const cachedOwner = localStorage.getItem("my-book-library:cloud-owner");
        if (!cachedOwner?.startsWith("clerk:") || cachedOwner === (userId ? `clerk:${userId}` : null)) return;
      } else {
        if (observedUser === userId) return;
        observedUser = userId;
      }
      websiteAccountGeneration++;
      const previousOwner = localStorage.getItem("my-book-library:cloud-owner");
      if (previousOwner?.startsWith("clerk:") && previousOwner !== (userId ? `clerk:${userId}` : null)) {
        pendingOpenLibraryDisconnectOwner = previousOwner;
      }
      cloudLibrary?.disconnect();
      verifiedOpenLibraryUser = null;
      websiteOwner = null;
      cloudLibrary?.enterGuest();
      void refreshWebsiteAccount();
    });
  });
}

function getOpenLibraryPushUser() {
  return verifiedOpenLibraryUser;
}

function readPendingOpenLibraryChanges(): ShelfChange[] {
  try {
    const pending = JSON.parse(localStorage.getItem(openLibraryPendingKey) || "[]");
    return Array.isArray(pending) ? pending : [];
  } catch {
    return [];
  }
}

function writePendingOpenLibraryChanges(pending: ShelfChange[]) {
  if (pending.length > 0) localStorage.setItem(openLibraryPendingKey, JSON.stringify(pending));
  else localStorage.removeItem(openLibraryPendingKey);
}

function showOpenLibraryStatus(message: string) {
  openLibrarySyncStatus.hidden = !message;
  openLibrarySyncStatus.textContent = message;
}

function showOpenLibrarySyncWarning(message: string) {
  const warning = document.getElementById("open-library-sync-warning")!;
  document.getElementById("open-library-sync-warning-message")!.textContent = message;
  warning.hidden = !message;
}
document.getElementById("open-library-sync-warning-dismiss")!.addEventListener("click", () => {
  showOpenLibrarySyncWarning("");
});

/** Saves the list without sending anything, for changes that came from Open Library. */
function saveLocalBooksWithoutPush(cloudChange = true) {
  localStorage.setItem(savedBooksKey, JSON.stringify(localBooks));
  openLibraryShelfSnapshot = shelfSnapshot(localBooks);
  if (cloudChange) cloudLibrary?.schedule();
}

function queueOpenLibraryChanges(changes: ShelfChange[]) {
  if (changes.length === 0) return;
  writePendingOpenLibraryChanges(
    mergePendingChanges(readPendingOpenLibraryChanges(), changes),
  );
  flushOpenLibraryChanges();
}

/** Saves the list and sends any shelf changes to Open Library when logged in. */
function persistLocalBooks() {
  const nextSnapshot = shelfSnapshot(localBooks);
  const changes = getOpenLibraryPushUser()
    ? diffShelves(openLibraryShelfSnapshot, nextSnapshot)
    : [];
  changes.forEach((change) => {
    if (change.status === null) return;
    localBooks.forEach((book) => {
      if (!book.openLibraryLocalOnly && workIdOf(book) === change.workId && book.status === change.status) {
        book.openLibraryRemoved = false;
      }
    });
  });
  saveLocalBooksWithoutPush();
  queueOpenLibraryChanges(changes);
}

function markOpenLibraryChangeSent(change: ShelfChange, username: string) {
  if (change.status === null) return;
  let changed = false;
  localBooks.forEach((book) => {
    if (book.openLibraryLocalOnly || workIdOf(book) !== change.workId || book.status !== change.status) return;
    if (book.openLibrarySyncUsername === username && !book.openLibraryRemoved) return;
    book.openLibrarySyncUsername = username;
    book.openLibraryRemoved = false;
    changed = true;
  });
  if (changed) saveLocalBooksWithoutPush();
}

function handleOpenLibraryLoggedOut() {
  showOpenLibrarySyncWarning("");
  verifiedOpenLibraryUser = null;
  localStorage.removeItem(openLibraryPushUserKey);
  updateOpenLibraryAccountView();
  const waiting = readPendingOpenLibraryChanges().length;
  showOpenLibraryStatus(waiting > 0
    ? `Open Library logged you out. Log in again to send ${waiting} waiting ${waiting === 1 ? "change" : "changes"}.`
    : "Open Library logged you out. Log in again to keep sending changes.");
}

function flushOpenLibraryChanges() {
  if (!openLibraryFlush) {
    openLibraryFlush = sendPendingOpenLibraryChanges().finally(() => {
      openLibraryFlush = null;
    });
  }
  return openLibraryFlush;
}

async function sendPendingOpenLibraryChanges() {
  window.clearTimeout(openLibraryRetryTimer);
  let sent = 0;
  while (true) {
    const username = getOpenLibraryPushUser();
    const [change] = readPendingOpenLibraryChanges();
    if (!username || !change) break;
    const remaining = readPendingOpenLibraryChanges().length;
    showOpenLibraryStatus(`Sending ${remaining} ${remaining === 1 ? "change" : "changes"} to Open Library…`);

    let response: Response;
    let data: any = {};
    try {
      response = await fetch("/api/openlibrary-shelf.json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workKey: `/works/${change.workId}`,
          editionKey: change.editionKey,
          status: change.status,
        }),
      });
      data = await response.json().catch(() => ({}));
    } catch {
      showOpenLibraryStatus("Couldn't reach Open Library. Your changes will be sent again soon.");
      openLibraryRetryTimer = window.setTimeout(flushOpenLibraryChanges, 60 * 1000);
      return;
    }

    if (getOpenLibraryPushUser() !== username) {
      showOpenLibraryStatus("Open Library account changed. The previous account's sync was stopped.");
      return;
    }

    if (data.loggedOut) {
      handleOpenLibraryLoggedOut();
      return;
    }
    if (!response.ok && response.status !== 400) {
      showOpenLibraryStatus(`${data.error || "Open Library didn't accept a change."} It will be sent again soon.`);
      openLibraryRetryTimer = window.setTimeout(flushOpenLibraryChanges, 60 * 1000);
      return;
    }

    // A newer change to the same book may have been queued while this one was sending.
    const pending = readPendingOpenLibraryChanges();
    if (JSON.stringify(pending[0]) === JSON.stringify(change)) pending.shift();
    writePendingOpenLibraryChanges(pending);
    if (response.ok) {
      markOpenLibraryChangeSent(change, username);
      sent++;
    }
    await new Promise((resolve) => window.setTimeout(resolve, 250));
  }
  if (sent > 0) showOpenLibraryStatus("");
}

function updateOpenLibraryAccountView() {
  const pushUser = getOpenLibraryPushUser();
  openLibraryLoginFields.hidden = Boolean(pushUser) && !cloudReauthenticationRequired;
  openLibraryLoggedIn.hidden = !pushUser || cloudReauthenticationRequired;
  updateOpenLibraryLoginMethod();
  openLibraryLoggedInText.textContent = pushUser || "";
  openLibrarySyncTitle.textContent = pushUser && !cloudReauthenticationRequired ? "Open Library" : "Connect Open Library";
  updateOpenLibrarySyncSubmitLabel();
  updateOpenLibrarySyncLabel();
}

function getOpenLibraryLoginInput() {
  return usesOpenLibraryKeys() ? openLibraryAccessKeyInput : openLibraryEmailInput;
}

function usesOpenLibraryKeys() {
  return localStorage.getItem(openLibraryLoginMethodKey) === "keys";
}

function updateOpenLibraryLoginMethod() {
  const useKeys = usesOpenLibraryKeys();
  openLibraryPasswordFields.hidden = useKeys;
  openLibraryKeyFields.hidden = !useKeys;
  openLibraryMethodToggle.textContent = useKeys
    ? "Have a password? Log in with email instead"
    : "Signed up with Google? Use your Internet Archive keys";
}

async function logInToOpenLibrary() {
  const useKeys = usesOpenLibraryKeys();
  const credentials = useKeys
    ? { access: openLibraryAccessKeyInput.value.trim(), secret: openLibrarySecretKeyInput.value.trim() }
    : { email: openLibraryEmailInput.value.trim(), password: openLibraryPasswordInput.value };
  if (Object.values(credentials).some((value) => !value)) {
    openLibraryAccountMessage.textContent = useKeys
      ? "Enter both your access key and secret key."
      : "Enter your Open Library email and password.";
    return;
  }
  openLibrarySyncSubmit.disabled = true;
  setOpenLibrarySyncLocked(true);
  openLibraryAccountMessage.textContent = "Logging in to Open Library…";
  try {
    const response = await fetch("/api/openlibrary-account.json", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(credentials),
      signal: AbortSignal.timeout(180000),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.username) throw new Error(data.error || "Could not log in to Open Library.");
    openLibraryPasswordInput.value = "";
    openLibraryAccessKeyInput.value = "";
    openLibrarySecretKeyInput.value = "";

    const previousUsername = otherOpenLibraryAccountInList(data.username);
    if (
      previousUsername &&
      !window.confirm(`Switch from ${previousUsername} to ${data.username}? Books synced from ${previousUsername} will be replaced. Books added only in this app will stay.`)
    ) {
      await fetch("/api/openlibrary-account.json", { method: "DELETE" });
      openLibraryAccountMessage.textContent = "Account switch cancelled.";
      return;
    }

    localStorage.setItem(openLibraryPushUserKey, data.username);
    verifiedOpenLibraryUser = data.username;
    if (websiteOwner) {
      const backupKey = `my-book-library:openlibrary-pending-backup:${websiteOwner}`;
      const saved = localStorage.getItem(backupKey);
      if (saved) {
        const backup = JSON.parse(saved);
        if (backup.username === data.username && Array.isArray(backup.changes)) {
          writePendingOpenLibraryChanges(mergePendingChanges(readPendingOpenLibraryChanges(), backup.changes));
          localStorage.removeItem(backupKey);
        }
      }
    }
    cloudReauthenticationRequired = false;
    updateOpenLibraryAccountView();
    openLibraryAccountMessage.textContent = `Logged in as ${data.username}.`;
    if (!websiteOwner && data.cloudConnected) await cloudLibrary?.connect(data.username);
    await syncOpenLibrary(data.username, { confirmed: true, sendLocalOnlyBooks: true });
    closeOpenLibrarySyncAfterSuccess();
  } catch (error) {
    openLibraryAccountMessage.textContent = error instanceof Error
      ? error.message
      : "Could not log in to Open Library.";
  } finally {
    openLibrarySyncSubmit.disabled = false;
    if (!openLibrarySyncInProgress) setOpenLibrarySyncLocked(false);
  }
}

async function logOutOfOpenLibrary() {
  openLibraryLogoutButton.disabled = true;
  try {
    await cloudLibrary?.sync();
    const response = await fetch("/api/openlibrary-account.json", { method: "DELETE" });
    if (!response.ok) throw new Error("Logout failed");
    if (!websiteOwner) cloudLibrary?.disconnect();
    cloudReauthenticationRequired = false;
    if (!websiteOwner) {
      cloudLibraryStatus.textContent = document.getElementById("website-account")?.dataset.configured === "true"
        ? "Saved on this device. Sign in to sync between devices."
        : "Saved on this device. Account sign-in is not configured yet.";
    }
    verifiedOpenLibraryUser = null;
    localStorage.removeItem(openLibraryPushUserKey);
    writePendingOpenLibraryChanges([]);
    updateOpenLibraryAccountView();
    openLibraryAccountMessage.textContent = "";
    showOpenLibraryStatus("");
    showOpenLibrarySyncWarning("");
    openLibrarySyncDialog.close();
    cloudLibraryStatus.textContent = websiteOwner
      ? "Logged out of Open Library."
      : "Logged out of Open Library. Sign in to sync between devices.";
    updateAccountButton();
    openAccountDialog();
  } catch {
    openLibraryAccountMessage.textContent = "Could not log out. Try again.";
  } finally {
    openLibraryLogoutButton.disabled = false;
  }
}

async function checkOpenLibraryAccount() {
  const accountGeneration = websiteAccountGeneration;
  try {
    const response = await fetch("/api/openlibrary-account.json", { cache: "no-store" });
    const data = await response.json();
    if (accountGeneration !== websiteAccountGeneration) return;
    if (!response.ok) throw new Error("Account check failed");
    if (data.connected === true && typeof data.username === "string" && data.username) {
      localStorage.setItem(openLibraryPushUserKey, data.username);
      verifiedOpenLibraryUser = data.username;
      cloudReauthenticationRequired = false;
      updateOpenLibraryAccountView();
      if (!websiteOwner && data.cloudConnected) {
        await cloudLibrary?.connect(data.username);
      } else if (!websiteOwner && data.cloudConfigured) {
        cloudLibraryStatus.textContent = data.cloudError
          || "Sign in to your website account, or log in to Open Library again to enable cloud sync.";
      }
      updateOpenLibraryAccountView();
      flushOpenLibraryChanges();
    } else {
      const wasConnected = Boolean(getOpenLibraryPushUser()) || readPendingOpenLibraryChanges().length > 0;
      if (!websiteOwner) cloudLibrary?.disconnect();
      cloudReauthenticationRequired = false;
      if (wasConnected) handleOpenLibraryLoggedOut();
      else {
        verifiedOpenLibraryUser = null;
        updateOpenLibraryAccountView();
        showOpenLibraryStatus("");
      }
    }
  } catch {
    showOpenLibraryStatus("Could not check the Open Library connection. Your saved books were kept.");
  }
}

function syncOpenLibraryIfDue() {
  const username = getOpenLibraryPushUser();
  if (!username || cloudReauthenticationRequired || readPendingOpenLibraryChanges().length > 0) return;
  if (openLibrarySyncDue()) {
    void syncOpenLibrary(username, { quiet: true }).then(closeOpenLibrarySyncAfterSuccess);
  }
}

function updateOpenLibrarySyncLabel() {
  const username = cloudReauthenticationRequired ? null : getOpenLibraryPushUser();
  for (const button of [openLibrarySyncButton]) {
    button.textContent = username
      ? "Open Library connected"
      : button === openLibrarySyncButton ? "Continue with Open Library" : "Connect Open Library";
    button.title = username ? "Sync Open Library" : "";
    button.classList.toggle("is-connected", Boolean(username));
  }
  openLibrarySyncButtonSignedIn.textContent = "Import lists from Open Library";
  openLibrarySyncButtonSignedIn.classList.remove("is-connected");
  updateAccountButton();
}

function updateAccountButton() {
  const signedIn = websiteUserId === undefined
    ? Boolean(websiteOwner) || accountButton.dataset.initialSignedIn === "true"
    : Boolean(websiteUserId);
  const openLibraryOnly = !signedIn && Boolean(cloudReauthenticationRequired ? null : getOpenLibraryPushUser());
  const connected = signedIn || openLibraryOnly;
  const openLibrarySyncing = openLibraryOnly && (openLibraryStartupSyncPending || openLibrarySyncRunning);
  const websiteSyncing = signedIn && (openLibraryStartupSyncPending || openLibrarySyncRunning || cloudSyncRunning);
  const needsGoogleReconnect = signedIn && websiteGoogleReconnectRequired;
  accountButtonLabel.textContent = signedIn
    ? (websiteUserName || "Signed in")
    : openLibraryOnly ? "Open Library" : "Sign in to sync";
  accountButtonStatus.textContent = signedIn
    ? needsGoogleReconnect ? googleReconnectRunning ? "Reconnecting…" : "Reconnect Google" : websiteSyncing ? "Syncing your library…" : "Manage account"
    : openLibrarySyncing ? "Syncing…"
    : openLibraryOnly ? "Connected" : "Sync your reading lists";
  accountButton.classList.toggle("is-syncing", openLibrarySyncing || websiteSyncing);
  accountButton.classList.toggle("needs-google-reconnect", needsGoogleReconnect);
  mobileAccountButton.classList.toggle("needs-google-reconnect", needsGoogleReconnect);
  const avatarUrl = signedIn ? websiteUserImage : null;
  if (avatarUrl) {
    if (accountAvatarImage.getAttribute("src") !== avatarUrl) {
      accountAvatarImage.src = avatarUrl;
      accountAvatarImage.hidden = false;
      accountAvatarFallback.hidden = true;
    }
  } else {
    accountAvatarImage.removeAttribute("src");
    accountAvatarImage.hidden = true;
    accountAvatarFallback.hidden = false;
  }
  accountButton.title = signedIn
    ? needsGoogleReconnect ? "Reconnect your Google account. You are still signed in to My Reading List." : "Signed in to My Reading List"
    : `${accountButtonLabel.textContent}: ${accountButtonStatus.textContent}`;
  accountButton.classList.toggle("is-connected", connected);
  mobileAccountButton.classList.toggle("is-connected", connected);
  mobileAccountButton.textContent = needsGoogleReconnect ? googleReconnectRunning ? "Connecting…" : "Reconnect" : connected ? "Account" : "Sign in";
  mobileAccountButton.title = accountButton.title;
  accountDialog.dataset.signedIn = String(signedIn);
  accountDialog.dataset.openLibraryOnly = String(openLibraryOnly);
  accountSummary.textContent = websiteUserName ? `Signed in as ${websiteUserName}` : "Signed in";
}

// Right after loading, wait briefly for the account checks so the right popup opens.
let resolveStartupAccountCheck: () => void = () => {};
const startupAccountCheck = new Promise<void>((resolve) => { resolveStartupAccountCheck = resolve; });
let startupAccountCheckDone = false;
let accountDialogPending = false;
async function startGoogleReconnect() {
  if (googleReconnectRunning) return;
  googleReconnectRunning = true;
  accountDialog.close();
  googleReconnectStatus.textContent = "Connecting to Google…";
  googleReconnectStatus.hidden = false;
  accountButton.setAttribute("aria-busy", "true");
  mobileAccountButton.setAttribute("aria-busy", "true");
  updateAccountButton();
  try {
    const clerk = $clerkStore.get();
    if (!clerk?.loaded) throw new Error("Account controls are still loading. Please try again shortly.");
    const url = await reconnectGoogle(clerk, location.href, () => {
      googleReconnectStatus.textContent = "Verify your identity in the verification prompt to reconnect Google.";
    });
    googleReconnectStatus.textContent = "Opening Google…";
    location.assign(url.href);
  } catch (error) {
    cloudLibraryStatus.textContent = error instanceof Error ? error.message : "Could not reconnect Google. Please try again.";
    googleReconnectStatus.hidden = true;
    accountDialog.showModal();
  } finally {
    googleReconnectRunning = false;
    accountButton.removeAttribute("aria-busy");
    mobileAccountButton.removeAttribute("aria-busy");
    updateAccountButton();
  }
}
async function openAccountDialog() {
  if (!startupAccountCheckDone) {
    if (accountDialogPending) return;
    accountDialogPending = true;
    accountButton.setAttribute("aria-busy", "true");
    mobileAccountButton.setAttribute("aria-busy", "true");
    await Promise.race([startupAccountCheck, new Promise((resolve) => window.setTimeout(resolve, 5000))]);
    accountDialogPending = false;
    accountButton.removeAttribute("aria-busy");
    mobileAccountButton.removeAttribute("aria-busy");
  }
  if (websiteUserId && websiteGoogleReconnectRequired) {
    await startGoogleReconnect();
    return;
  }
  if (accountButton.classList.contains("is-connected") && accountDialog.dataset.signedIn !== "true") {
    openOpenLibrarySyncDialog();
    return;
  }
  if (!accountDialog.open) accountDialog.showModal();
}

type OpenLibrarySyncOptions = { confirmed?: boolean; quiet?: boolean; sendLocalOnlyBooks?: boolean };
function showOpenLibraryCheckingMessage() {
  openLibrarySyncMessage.textContent = "Your synced books are ready to use.\nChecking for updates from Open Library...";
}
// A sync of a large reading log can take half a minute, so a manual sync joins one already running.
let openLibrarySyncInProgress: {
  username: string;
  promise: Promise<void>;
  state: { quiet: boolean; sendLocalOnlyBooks: boolean };
} | null = null;

function syncOpenLibrary(username: string, options: OpenLibrarySyncOptions = {}): Promise<void> {
  if (!options.quiet) {
    accountDialog.close();
    if (!openLibrarySyncDialog.open) openLibrarySyncDialog.showModal();
    showOpenLibraryCheckingMessage();
  }
  const running = openLibrarySyncInProgress;
  if (running) {
    if (running.username !== username) {
      return running.promise.then(() => syncOpenLibrary(username, options));
    }
    if (!options.quiet) {
      running.state.quiet = false;
      showOpenLibraryCheckingMessage();
      openLibrarySyncSubmit.disabled = true;
    }
    if (options.sendLocalOnlyBooks) running.state.sendLocalOnlyBooks = true;
    return running.promise;
  }
  const state = { quiet: Boolean(options.quiet), sendLocalOnlyBooks: Boolean(options.sendLocalOnlyBooks) };
  openLibrarySyncRunning = true;
  updateAccountButton();
  setOpenLibrarySyncLocked(true);
  const promise = runOpenLibrarySync(username, Boolean(options.confirmed), state)
    .finally(() => {
      openLibrarySyncInProgress = null;
      openLibrarySyncRunning = false;
      updateAccountButton();
      setOpenLibrarySyncLocked(false);
    });
  openLibrarySyncInProgress = { username, promise, state };
  return promise;
}

// The last synced Open Library name is shared by every website account in this browser,
// so only treat it as a switch when the current list still holds that account's books.
function otherOpenLibraryAccountInList(username: string) {
  const previousUsername = localStorage.getItem(openLibraryUsernameKey);
  if (!previousUsername || previousUsername === username) return null;
  return localBooks.some((book) => book.openLibrarySyncUsername === previousUsername) ? previousUsername : null;
}

async function runOpenLibrarySync(
  username: string,
  confirmed: boolean,
  state: { quiet: boolean; sendLocalOnlyBooks: boolean },
) {
  const accountGeneration = websiteAccountGeneration;
  const previousUsername = confirmed ? null : otherOpenLibraryAccountInList(username);
  // Background syncs must never pop up a question; the user can confirm by syncing manually.
  if (previousUsername && state.quiet) return;
  if (
    previousUsername &&
    !window.confirm(`Switch from ${previousUsername} to ${username}? Books synced from ${previousUsername} will be replaced. Books added only in this app will stay.`)
  ) {
    openLibrarySyncMessage.textContent = "Account switch cancelled.";
    return;
  }

  if (!state.quiet) openLibrarySyncSubmit.disabled = true;

  try {
    // Wait for the account check so the cloud copy is current; an old copy would overwrite newer edits like ratings.
    await websiteAccountCheck;
    await cloudLibrary?.sync();
    // Send waiting changes first so the pull doesn't undo them.
    if (getOpenLibraryPushUser()) await flushOpenLibraryChanges();
    const waitingChanges = readPendingOpenLibraryChanges().length;
    if (waitingChanges > 0 && getOpenLibraryPushUser()) {
      throw new Error(`${waitingChanges} ${waitingChanges === 1 ? "change hasn't" : "changes haven't"} reached Open Library yet, so syncing was skipped to keep them. Try again in a minute.`);
    }

    if (accountGeneration !== websiteAccountGeneration || getOpenLibraryPushUser() !== username) return;
    const booksBeforePull = structuredClone(localBooks);
    showOpenLibraryCheckingMessage();
    if (!state.quiet) showOpenLibraryStatus("Checking for updates from Open Library.");
    const response = await fetch(
      `/api/openlibrary-reading-log.json?username=${encodeURIComponent(username)}`,
      { signal: AbortSignal.timeout(180000) },
    );
    const data = await response.json();
    if (accountGeneration !== websiteAccountGeneration || getOpenLibraryPushUser() !== username) return;
    if (!response.ok) throw new Error(data.error || "Could not sync Open Library.");
    if (getOpenLibraryPushUser() !== username) {
      throw new Error("Open Library account changed. Your current library was kept.");
    }

    if (!Array.isArray(data.books) || !Array.isArray(data.incompleteShelves)) {
      throw new Error("Open Library returned an incomplete sync response. Your saved books were kept. Please try again.");
    }
    const syncedBooks = data.books;
    const incompleteShelves = Array.isArray(data.incompleteShelves)
      ? data.incompleteShelves
      : [];
    const incompleteStatuses = new Set(
      incompleteShelves.map((shelf: any) => shelf.status),
    );
    const previousSyncedBooks = booksBeforePull.filter(
      (book) => book.openLibrarySyncUsername === username,
    );

    function matchesSyncedBook(existingBook: any, syncedBook: any) {
      const existingEditionKey = existingBook.loggedEditionKey || existingBook.editionKey;
      const syncedEditionKey = syncedBook.loggedEditionKey || syncedBook.editionKey;
      if (existingEditionKey && syncedEditionKey) {
        return existingEditionKey === syncedEditionKey;
      }
      if (existingBook.openLibrarySyncUsername || syncedBook.openLibrarySyncUsername) {
        const existingWorkKey = existingBook.workKey || existingBook.key;
        const syncedWorkKey = syncedBook.workKey || syncedBook.key;
        if (existingWorkKey && syncedWorkKey) return existingWorkKey === syncedWorkKey;
      }
      return isSameBook(existingBook, syncedBook);
    }

    const syncedBookIndex = createSyncBookIndex(syncedBooks, (syncedBook, existingBook) =>
      matchesSyncedBook(existingBook, syncedBook),
    );
    const previousBookIndex = createSyncBookIndex(previousSyncedBooks, matchesSyncedBook);
    const syncedWorkIds = new Set(syncedBooks.map((book: any) => workIdOf(book)).filter(Boolean));
    const nextBooks = booksBeforePull.flatMap((book) => {
      if (!book.openLibrarySyncUsername) return [book];
      if (book.openLibrarySyncUsername !== username) return [];
      if (incompleteStatuses.has(book.status)) return [book];

      const isStillOnOpenLibrary = syncedBookIndex.findIndex(book) >= 0;
      if (isStillOnOpenLibrary) return [];
      // Open Library holds one edition per work; when it has another edition of this one, keep this copy here only.
      const otherEditionOnOpenLibrary = syncedWorkIds.has(workIdOf(book));
      if (otherEditionOnOpenLibrary) {
        const { openLibrarySyncUsername, openLibraryRemoved, loggedEditionKey, ...localBook } = book;
        return [{ ...localBook, openLibraryLocalOnly: true }];
      }
      return [];
    });

    const nextBookIndex = createSyncBookIndex(nextBooks, matchesSyncedBook);
    syncedBooks.forEach((book: any) => {
      const previousSyncedBook = previousBookIndex.find({ ...book, openLibrarySyncUsername: username });
      const syncedBook = {
        ...previousSyncedBook,
        ...book,
        isbn: book.isbn || previousSyncedBook?.isbn || null,
        publisher: book.publisher || previousSyncedBook?.publisher || null,
        openLibrarySyncUsername: username,
        openLibraryRemoved: false,
      };
      const existingIndex = nextBookIndex.findIndex(syncedBook);
      const existingBook = existingIndex >= 0 ? nextBooks[existingIndex] : previousSyncedBook;
      syncedBook.dateAdded = (existingBook?.status === book.status && existingBook.dateAdded)
        || book.dateAdded || existingBook?.dateAdded || Date.now();

      if (existingIndex >= 0) {
        const { openLibraryLocalOnly, ...existingBook } = nextBooks[existingIndex];
        nextBooks[existingIndex] = {
          ...existingBook,
          ...syncedBook,
        };
        nextBookIndex.set(existingIndex, nextBooks[existingIndex]);
      } else {
        nextBooks.push(syncedBook);
        nextBookIndex.set(nextBooks.length - 1, syncedBook);
      }
    });

    const mergedBooks = preserveOpenLibraryEdits(booksBeforePull, localBooks, nextBooks);
    const listChanged = JSON.stringify(mergedBooks) !== JSON.stringify(localBooks);
    localBooks = mergedBooks;
    saveLocalBooksWithoutPush();
    if (listChanged) refreshLibraryView();
    await cloudLibrary?.sync();
    if (accountGeneration !== websiteAccountGeneration || getOpenLibraryPushUser() !== username) return;
    localStorage.setItem(openLibraryUsernameKey, username);
    localStorage.setItem(openLibraryLastSyncKey, String(Date.now()));
    const incompleteMessage = incompleteShelves
      .map((shelf: any) => `Open Library stopped paging the ${shelf.status} shelf; older synced books were kept`)
      .join(". ");
    const syncWarnings = incompleteMessage;
    const syncResult = syncWarnings
      ? `Synced ${syncedBooks.length} books from ${username}. ${syncWarnings}.`
      : `Synced ${syncedBooks.length} books from ${username}.`;
    localStorage.setItem(openLibraryLastSyncResultKey, syncWarnings);
    updateOpenLibrarySyncLabel();

    if (state.sendLocalOnlyBooks && getOpenLibraryPushUser() === username) {
      // Books added only here go to Open Library, unless Open Library already has that work.
      const syncedWorkIds = new Set(syncedBooks.map((book: any) => workIdOf(book)));
      const localOnlyChanges = diffShelves(
        new Map(),
        shelfSnapshot(localBooks.filter((book) => !book.openLibrarySyncUsername)),
      ).filter((change) => !syncedWorkIds.has(change.workId));
      if (localOnlyChanges.length > 0) {
        openLibrarySyncMessage.textContent = `Sending ${localOnlyChanges.length} books that were only here to Open Library…`;
        queueOpenLibraryChanges(localOnlyChanges);
        await flushOpenLibraryChanges();
        if (readPendingOpenLibraryChanges().length > 0) {
          throw new Error("Some changes are still waiting to reach Open Library. Your saved books were kept.");
        }
      }
    }

    openLibrarySyncMessage.textContent = syncWarnings ? syncResult : "Up to date.";
    showOpenLibraryStatus(syncWarnings ? syncResult : "");
    showOpenLibrarySyncWarning(syncWarnings ? syncResult : "");
  } catch (error) {
    if (accountGeneration !== websiteAccountGeneration || getOpenLibraryPushUser() !== username) return;
    const message = error instanceof Error
      ? error.name === "TimeoutError"
        ? "Open Library took too long. Your saved books were kept. Please try again."
        : error.message
      : "Could not sync Open Library.";
    openLibrarySyncMessage.textContent = message;
    showOpenLibraryStatus(message);
    showOpenLibrarySyncWarning(message);
  } finally {
    openLibrarySyncSubmit.disabled = false;
  }
}

function countBrowserOnlyBooks() {
  return shelfSnapshot(localBooks.filter((book) => !book.openLibrarySyncUsername)).size;
}

// On touch screens, focusing a text field pops up the keyboard and covers the dialog.
function canAutoFocusTextFields() {
  return window.matchMedia("(hover: hover) and (pointer: fine)").matches;
}

function openOpenLibrarySyncDialog() {
  updateOpenLibraryAccountView();
  const browserOnlyCount = getOpenLibraryPushUser() ? countBrowserOnlyBooks() : 0;
  if (openLibrarySyncInProgress) {
    showOpenLibraryCheckingMessage();
  } else {
    openLibrarySyncMessage.textContent = browserOnlyCount > 0
      ? `${browserOnlyCount} ${browserOnlyCount === 1 ? "book is" : "books are"} saved only in this browser. Sync now sends ${browserOnlyCount === 1 ? "it" : "them"} to Open Library.`
      : getOpenLibraryPushUser()
        && getOpenLibraryPushUser() === localStorage.getItem(openLibraryUsernameKey)
        && localStorage.getItem(openLibraryLastSyncKey)
        ? localStorage.getItem(openLibraryLastSyncResultKey) || "Up to date."
        : "";
  }
  openLibrarySyncDialog.showModal();
  if (getOpenLibraryPushUser()) openLibrarySyncSubmit.focus();
  else if (!canAutoFocusTextFields()) openLibrarySyncDialog.focus();
  else getOpenLibraryLoginInput().focus();
}

function updateOpenLibrarySyncSubmitLabel() {
  openLibrarySyncSubmit.textContent = getOpenLibraryPushUser() && !cloudReauthenticationRequired
    ? "Sync now"
    : "Log in and sync";
}

// Give every text box in the account and Open Library boxes a clear (×) button, like the search boxes.
document.querySelectorAll<HTMLInputElement>(
  "#website-account input, #open-library-sync-dialog input, #open-library-import-dialog input",
).forEach((input) => {
  if (!["text", "email", "password"].includes(input.type)) return;
  // :placeholder-shown hides the × whenever the box is empty, including when code empties it.
  if (!input.placeholder) input.placeholder = " ";
  const wrap = document.createElement("span");
  wrap.className = "dialog-input-wrap";
  input.replaceWith(wrap);
  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "dialog-input-clear";
  clear.setAttribute("aria-label", "Clear");
  clear.title = "Clear";
  clear.textContent = "×";
  clear.addEventListener("click", () => {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.focus();
  });
  wrap.append(input, clear);
});
const openLibraryBackButton = document.getElementById("open-library-sync-back") as HTMLButtonElement;
// Opened from the account box: swap boxes so the back arrow can return to it.
const openOpenLibraryFromAccount = () => {
  accountDialog.close();
  openOpenLibrarySyncDialog();
  openLibraryBackButton.hidden = false;
};
openLibrarySyncButton.addEventListener("click", openOpenLibraryFromAccount);
const importDialog = document.getElementById("open-library-import-dialog") as HTMLDialogElement;
const importForm = document.getElementById("open-library-import-form") as HTMLFormElement;
const importUsername = document.getElementById("open-library-import-username") as HTMLInputElement;
const importMessage = document.getElementById("open-library-import-message") as HTMLElement;
const importSubmit = document.getElementById("open-library-import-submit") as HTMLButtonElement;
let importRunning = false;
const importDismissButtons = ["open-library-import-back", "open-library-import-close", "open-library-import-cancel"]
  .map((id) => document.getElementById(id) as HTMLButtonElement);
function setImportRunning(running: boolean) {
  importRunning = running;
  importSubmit.disabled = running;
  importUsername.disabled = running;
  importDismissButtons.forEach((button) => { button.disabled = running; });
  importForm.setAttribute("aria-busy", String(running));
}
openLibrarySyncButtonSignedIn.addEventListener("click", () => {
  accountDialog.close();
  if (importRunning) {
    importDialog.showModal();
    return;
  }
  importMessage.textContent = "";
  importMessage.dataset.state = "";
  importDialog.showModal();
  if (canAutoFocusTextFields()) importUsername.focus();
});
document.getElementById("open-library-import-back")?.addEventListener("click", () => {
  if (importRunning) return;
  importDialog.close();
  accountDialog.showModal();
});
for (const id of ["open-library-import-close", "open-library-import-cancel"]) {
  document.getElementById(id)?.addEventListener("click", () => {
    if (!importRunning) importDialog.close();
  });
}
importDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && importRunning) event.preventDefault();
});
importDialog.addEventListener("cancel", (event) => {
  if (importRunning) event.preventDefault();
});
importDialog.addEventListener("click", (event) => {
  if (event.target !== importDialog || importRunning) return;
  const rect = importDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right
    || event.clientY < rect.top || event.clientY > rect.bottom) importDialog.close();
});
importForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (importRunning) return;
  const owner = websiteOwner;
  const accountGeneration = websiteAccountGeneration;
  importMessage.dataset.state = "error";
  if (!owner || !websiteUserId) {
    importMessage.textContent = "Sign in to your website account before importing.";
    return;
  }
  const username = importUsername.value.trim();
  if (!/^[\w.-]{1,64}$/.test(username)) {
    importMessage.textContent = "Enter a valid Open Library username.";
    return;
  }
  setImportRunning(true);
  importMessage.dataset.state = "pending";
  importMessage.textContent = "Importing your public reading lists... This can take a few minutes. Please keep this box open.";
  try {
    const response = await fetch(`/api/openlibrary-reading-log.json?public=1&username=${encodeURIComponent(username)}`, {
      credentials: "omit",
      signal: AbortSignal.timeout(180000),
    });
    const data = await response.json();
    if (owner !== websiteOwner || accountGeneration !== websiteAccountGeneration || !websiteUserId) {
      throw new Error("Your account changed. No books were imported. Please try again.");
    }
    if (!response.ok) throw new Error(data.error || "Could not import Open Library lists. Your saved books were kept.");
    if (data.username !== username || !Array.isArray(data.incompleteShelves)) {
      throw new Error("Open Library returned an invalid import response. Your saved books were kept.");
    }
    const imported = mergeOpenLibraryImport(localBooks, data.books);
    localBooks = imported.books;
    saveLocalBooksWithoutPush();
    if (imported.added) refreshLibraryView();
    importMessage.textContent = `Imported ${imported.added} new ${imported.added === 1 ? "book" : "books"} into your website account. This import does not connect Open Library.`;
    if (data.incompleteShelves.length || data.truncated) {
      importMessage.dataset.state = "warning";
      importMessage.textContent += " Some shelves were incomplete. You can import again later; existing books will be kept.";
    } else {
      importMessage.dataset.state = "success";
      importDialog.close();
    }
  } catch (error) {
    importMessage.dataset.state = "error";
    importMessage.textContent = error instanceof Error
      ? error.name === "TimeoutError" ? "Open Library took too long. No books were imported. Please try again." : error.message
      : "Could not import Open Library lists. Your saved books were kept.";
  } finally {
    setImportRunning(false);
  }
});
openLibraryBackButton.addEventListener("click", () => {
  if (openLibrarySyncLocked) return;
  openLibrarySyncDialog.close();
  accountDialog.showModal();
});
openLibrarySyncDialog.addEventListener("close", () => {
  openLibraryBackButton.hidden = true;
  window.clearTimeout(openLibrarySyncCloseTimer);
});
accountButton.addEventListener("click", openAccountDialog);
mobileAccountButton.addEventListener("click", openAccountDialog);
document.getElementById("account-dialog-close")?.addEventListener("click", () => accountDialog.close());
accountDialog.addEventListener("click", (event) => {
  if (event.target !== accountDialog) return;
  const rect = accountDialog.getBoundingClientRect();
  if (event.clientX < rect.left || event.clientX > rect.right
    || event.clientY < rect.top || event.clientY > rect.bottom) accountDialog.close();
});
openLibraryMethodToggle.addEventListener("click", () => {
  localStorage.setItem(openLibraryLoginMethodKey, usesOpenLibraryKeys() ? "password" : "keys");
  openLibrarySyncMessage.textContent = "";
  updateOpenLibraryLoginMethod();
  if (canAutoFocusTextFields()) getOpenLibraryLoginInput().focus();
});
openLibraryLogoutButton.addEventListener("click", logOutOfOpenLibrary);
function setOpenLibrarySyncLocked(locked: boolean) {
  openLibrarySyncLocked = locked;
  openLibrarySyncCancel.disabled = locked;
  openLibraryLogoutButton.disabled = locked;
  openLibrarySyncForm.setAttribute("aria-busy", String(locked));
  for (const id of ["open-library-sync-close", "open-library-sync-back"]) {
    const button = document.getElementById(id) as HTMLButtonElement | null;
    if (button) button.disabled = locked;
  }
}

openLibrarySyncCancel.addEventListener("click", () => {
  if (!openLibrarySyncLocked) openLibrarySyncDialog.close();
});
document.getElementById("open-library-sync-close")?.addEventListener("click", () => {
  if (!openLibrarySyncLocked) openLibrarySyncDialog.close();
});
// Escape would close the box mid-sync, so block it while syncing.
openLibrarySyncDialog.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && openLibrarySyncLocked) event.preventDefault();
});
openLibrarySyncDialog.addEventListener("cancel", (event) => {
  if (openLibrarySyncLocked) event.preventDefault();
});

openLibrarySyncDialog.addEventListener("click", (event) => {
  if (event.target !== openLibrarySyncDialog || openLibrarySyncLocked) return;
  const rect = openLibrarySyncDialog.getBoundingClientRect();
  const isOutside = event.clientX < rect.left || event.clientX > rect.right ||
    event.clientY < rect.top || event.clientY > rect.bottom;
  if (isOutside) openLibrarySyncDialog.close();
});

let openLibrarySyncCloseTimer = 0;
function closeOpenLibrarySyncAfterSuccess() {
  window.clearTimeout(openLibrarySyncCloseTimer);
  if (!openLibrarySyncDialog.open || openLibrarySyncMessage.textContent !== "Up to date.") return;
  openLibrarySyncCloseTimer = window.setTimeout(() => {
    if (openLibrarySyncDialog.open && !openLibrarySyncInProgress
      && openLibrarySyncMessage.textContent === "Up to date.") {
      openLibrarySyncDialog.close();
    }
  }, 1200);
}

openLibrarySyncForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  window.clearTimeout(openLibrarySyncCloseTimer);
  const pushUser = getOpenLibraryPushUser();
  if (pushUser && !cloudReauthenticationRequired) {
    await syncOpenLibrary(pushUser, { sendLocalOnlyBooks: true });
    closeOpenLibrarySyncAfterSuccess();
  } else {
    logInToOpenLibrary();
  }
});

updateOpenLibrarySyncLabel();
updateOpenLibraryAccountView();
if (readPendingOpenLibraryChanges().length > 0 && !getOpenLibraryPushUser()) {
  handleOpenLibraryLoggedOut();
}
window.setTimeout(async () => {
  try {
    try {
      await refreshWebsiteAccount();
      await checkOpenLibraryAccount();
    } finally {
      startupAccountCheckDone = true;
      resolveStartupAccountCheck();
    }
    await flushOpenLibraryChanges();
    const startupUser = cloudReauthenticationRequired ? null : getOpenLibraryPushUser();
    if (startupUser && openLibrarySyncDue()) {
      const startupSync = syncOpenLibrary(startupUser, { quiet: true });
      openLibrarySyncSubmit.disabled = true;
      await startupSync;
      // Close it whether the site or you opened it during the sync.
      closeOpenLibrarySyncAfterSuccess();
    }
  } finally {
    openLibraryStartupSyncPending = false;
    updateAccountButton();
  }
}, 500);
keepTypingFocus();
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    void refreshWebsiteAccount();
    syncOpenLibraryIfDue();
  }
});
window.addEventListener("online", () => {
  void refreshWebsiteAccount();
  flushOpenLibraryChanges();
});
window.setInterval(() => {
  if (document.visibilityState === "visible") void cloudLibrary?.sync();
}, 60 * 1000);
window.addEventListener("pagehide", () => cloudLibrary?.capture());

function activatePanel(target: string) {
  const previousTarget = document.querySelector<HTMLElement>(".category-panel.active")?.id;
  if (previousTarget !== target) window.dispatchEvent(new Event("library:exit-selection-mode"));
  buttons.forEach((button) =>
    button.classList.toggle(
      "active",
      button.getAttribute("data-target") === target,
    ),
  );
  panels.forEach((panel) =>
    panel.classList.toggle("active", panel.id === target),
  );
  panelLanguageLoaders.get(target)?.();
  updateBackToTopButton();
}

function updateBackToTopButton() {
  const activePanel = document.querySelector<HTMLElement>(
    ".category-panel.active",
  );
  const isShelfPanel = activePanel?.id !== "search-db";
  backToTopButton!.hidden = !isShelfPanel || window.scrollY < 40;
}

window.addEventListener("scroll", updateBackToTopButton, { passive: true });
backToTopButton?.addEventListener("click", () => {
  window.scrollTo({
    top: 0,
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
});

function clearSearchInputs() {
  document.querySelectorAll<HTMLInputElement>(
    "#global-book-search, .category-panel .filter-input-wrap .search-input",
  ).forEach((input) => {
    if (!input.value) return;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

document.getElementById("home-link")?.addEventListener("click", (event) => {
  event.preventDefault();
  activatePanel("search-db");
  persistPanel("search-db");
  document.getElementById("reset-search-filters")?.click();
  document.querySelectorAll<HTMLInputElement>(".category-panel .filter-input-wrap .search-input").forEach((input) => {
    if (!input.value) return;
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  window.scrollTo({ top: 0 });
});

const coverLightbox = document.createElement("dialog");
coverLightbox.className = "cover-lightbox";
const coverLightboxImage = document.createElement("img");
coverLightboxImage.referrerPolicy = "no-referrer";
coverLightbox.appendChild(coverLightboxImage);
let coverLightboxRequest = 0;
coverLightbox.addEventListener("click", () => coverLightbox.close());
document.body.appendChild(coverLightbox);

function openCoverLightbox(cover: HTMLImageElement) {
  const largeSrc = cover.src
    .replace(/-M\.jpg(?=\?|$)/, "-L.jpg")
    .replace(
      /^https:\/\/archive\.org\/services\/img\/([^/?#]+)$/,
      "https://archive.org/download/$1/page/cover_w800.jpg",
    );
  coverLightboxImage.onerror = null;
  coverLightboxImage.src = cover.src;
  coverLightboxImage.alt = cover.alt;
  coverLightbox.showModal();

  const requestId = ++coverLightboxRequest;
  if (largeSrc === cover.src) return;
  const largeImage = new Image();
  largeImage.referrerPolicy = "no-referrer";
  largeImage.onload = () => {
    if (requestId === coverLightboxRequest) coverLightboxImage.src = largeSrc;
  };
  largeImage.src = largeSrc;
}

function createCoverZoomButton(image: HTMLImageElement) {
  const zoomButton = document.createElement("button");
  zoomButton.type = "button";
  zoomButton.className = "book-detail-cover-zoom";
  zoomButton.setAttribute("aria-label", `View full-size ${image.alt.replace(/^Cover/, "cover")}`);
  zoomButton.title = "View full-size cover";
  zoomButton.addEventListener("mousedown", (event) => {
    if (event.button === 0) event.preventDefault();
  });
  zoomButton.addEventListener("click", () => openCoverLightbox(image));
  zoomButton.appendChild(image);
  return zoomButton;
}

const savedBookDetailDialog = document.createElement("dialog");
savedBookDetailDialog.className = "edition-dialog saved-book-detail-dialog";
savedBookDetailDialog.addEventListener("click", (event) => {
  if (event.target === savedBookDetailDialog) savedBookDetailDialog.close();
});
document.body.appendChild(savedBookDetailDialog);

window.addEventListener("library:book-details", (event) => {
  const { card, cover, book } = (event as CustomEvent).detail;
  openSavedBookDetails(card, cover || document.createElement("img"), book);
});

function ratingControlForBook(book: any) {
  return createBookRating(book.rating, (rating) => {
    const currentBook = localBooks.find((item) => isSameBook(item, book));
    if (!currentBook || currentBook.status !== "Read") {
      throw new Error("This book is no longer in Read. Reopen its details to rate it.");
    }
    const previousRating = currentBook.rating;
    if (rating === null) delete currentBook.rating;
    else currentBook.rating = rating;
    try {
      saveLocalBooksWithoutPush();
    } catch (error) {
      if (previousRating === undefined) delete currentBook.rating;
      else currentBook.rating = previousRating;
      throw error;
    }
    refreshLibraryView();
  });
}

function openSavedBookDetails(card: HTMLElement, cover: HTMLImageElement | null, searchBook: any = null) {
  const coverSrc = cover?.src || "";
  const localBook = searchBook || (card.dataset.localBookKey
    ? localBooks.find((book) => String(getBookIdentity(book)) === card.dataset.localBookKey)
    : null);
  const title = String(localBook?.title || card.querySelector("h4")?.textContent || cover?.alt || "").trim();
  const subtitle = String(localBook?.subtitle || card.querySelector(".subtitle-text")?.textContent || "").trim();
  const author = String(localBook?.author || card.querySelector(".author-text")?.textContent || "Not listed").trim();
  const published = String(
    localBook?.pubDate ||
    card.querySelector(".pub-date-text")?.textContent?.replace(/^Published:\s*/, "") ||
    card.dataset.year ||
    "Not listed",
  ).trim();
  const language = String(
    localBook?.editionLanguage ||
    localBook?.language ||
    card.dataset.language ||
    editionLanguageCache[normalizeEditionId(localBook?.editionKey || card.dataset.editionKey || "")] ||
    "Not listed",
  ).trim();
  const publisher = String(localBook?.publisher || card.dataset.publisher || "Not listed").trim();
  const isbn = String(localBook?.isbn || card.dataset.isbn || "Not listed").trim();
  const editionKey = String(localBook?.editionKey || card.dataset.editionKey || "");
  const editionId = normalizeEditionId(editionKey);
  const editionLink = localBook?.editionUrl ||
    card.querySelector<HTMLAnchorElement>(".edition-link-text a")?.href ||
    (editionId ? `https://openlibrary.org/books/${editionId}` : "");

  const header = document.createElement("div");
  header.className = "edition-dialog-header";
  const heading = document.createElement("h3");
  heading.textContent = "Book details";
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "edition-dialog-close";
  closeButton.textContent = "Close";
  closeButton.autofocus = true;
  closeButton.addEventListener("click", () => savedBookDetailDialog.close());
  header.append(heading, closeButton);

  const body = document.createElement("div");
  body.className = "category-edition-preview-body";
  if (coverSrc) {
    const image = document.createElement("img");
    image.className = "category-edition-preview-cover";
    image.alt = `Cover of ${title}`;
    image.referrerPolicy = "no-referrer";
    const largeSrc = coverSrc
      .replace(/-M\.jpg(?=\?|$)/, "-L.jpg")
      .replace(
        /^https:\/\/archive\.org\/services\/img\/([^/?#]+)$/,
        "https://archive.org/download/$1/page/cover_w800.jpg",
      );
    if (largeSrc !== coverSrc) {
      image.onerror = () => {
        image.onerror = null;
        image.src = coverSrc;
      };
    }
    image.src = largeSrc;
    body.appendChild(createCoverZoomButton(image));
  } else {
    const placeholder = document.createElement("div");
    placeholder.className = "category-edition-preview-cover category-book-detail-no-cover";
    placeholder.textContent = "No cover available";
    body.appendChild(placeholder);
  }

  const details = document.createElement("div");
  details.className = "category-edition-preview-details";
  const bookTitle = document.createElement("h4");
  bookTitle.textContent = title;
  details.appendChild(bookTitle);
  if (subtitle) {
    const subtitleText = document.createElement("p");
    subtitleText.className = "category-edition-preview-subtitle";
    subtitleText.textContent = subtitle;
    details.appendChild(subtitleText);
  }
  const authorText = document.createElement("p");
  authorText.className = "category-book-detail-author";
  authorText.textContent = author;
  details.appendChild(authorText);

  const metadata = document.createElement("dl");
  metadata.className = "category-edition-preview-meta";
  const metadataItems: Array<[string, string]> = [
    ["Language", getDetailLanguageName(language)],
    ["Published", published],
    ["Publisher", publisher],
    ["ISBN", isbn],
  ];
  metadataItems.forEach(([label, value]) => {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    term.textContent = label;
    const description = document.createElement("dd");
    description.textContent = value;
    item.append(term, description);
    metadata.appendChild(item);
  });
  details.appendChild(metadata);

  const savedBook = localBooks.find((book) => localBook && isSameBook(book, localBook));
  if (savedBook?.status === "Read") {
    details.appendChild(ratingControlForBook(savedBook));
  }

  if (editionLink) {
    const openLink = document.createElement("a");
    openLink.className = "category-edition-open-link";
    openLink.href = editionLink;
    openLink.target = "_blank";
    openLink.rel = "noopener noreferrer";
    openLink.textContent = "Open in Open Library";
    details.appendChild(openLink);
  }
  body.appendChild(details);
  savedBookDetailDialog.replaceChildren(header, body);
  savedBookDetailDialog.showModal();
}

document.addEventListener("click", (event) => {
  const target = event.target as HTMLElement;
  const savedCover = target.closest<HTMLImageElement>(".card .cover-img");
  if (savedCover && !savedCover.closest(".selection-mode")) {
    const card = savedCover.closest<HTMLElement>(".card");
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    openSavedBookDetails(card, savedCover);
    return;
  }
  const savedRating = target.closest<HTMLElement>(".local-book-card .saved-book-rating");
  if (savedRating && !savedRating.closest(".selection-mode")) {
    const card = savedRating.closest<HTMLElement>(".card");
    if (!card) return;
    event.preventDefault();
    event.stopPropagation();
    openSavedBookDetails(card, card.querySelector<HTMLImageElement>(".cover-img"));
    return;
  }

});

document.addEventListener("click", (event) => {
  const target = (event.target as HTMLElement).closest<HTMLAnchorElement>(
    ".author-search-link",
  );
  if (!target) return;

  event.preventDefault();
  event.stopPropagation();
  const query = target.dataset.authorQuery?.trim();
  if (!query) return;

  clearSearchInputs();
  activatePanel("search-db");
  const authorKey = target.dataset.authorKey?.trim() || "";
  const authorExact = target.dataset.authorExact === "true";
  persistPanel("search-db", query, true, authorKey, authorExact);
  window.dispatchEvent(
    new CustomEvent("book-library:author-search", {
      detail: { query, authorOnly: true, authorKey, authorExact },
    }),
  );
});

const categoryEditionDialog = document.createElement("dialog");
categoryEditionDialog.className = "edition-dialog";
categoryEditionDialog.addEventListener("click", (event) => {
  if (event.target !== categoryEditionDialog) return;
  const rect = categoryEditionDialog.getBoundingClientRect();
  const isOutside = event.clientX < rect.left || event.clientX > rect.right ||
    event.clientY < rect.top || event.clientY > rect.bottom;
  if (isOutside) categoryEditionDialog.close();
});
document.body.appendChild(categoryEditionDialog);

// Guards against a slower, earlier request overwriting a later click's results.
let editionRequestId = 0;

function showCategoryEditionUnavailable(title: string) {
  categoryEditionDialog.innerHTML = "";
  const header = document.createElement("div");
  header.className = "edition-dialog-header";
  const heading = document.createElement("h3");
  heading.textContent = `Editions of ${title}`;
  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "edition-dialog-close";
  closeButton.textContent = "Close";
  closeButton.addEventListener("click", () => categoryEditionDialog.close());
  header.append(heading, closeButton);
  const notice = document.createElement("p");
  notice.className = "edition-unavailable-notice";
  notice.textContent = "Open Library is temporarily unavailable. Please try again later.";
  categoryEditionDialog.append(header, notice);
  categoryEditionDialog.showModal();
}

window.addEventListener("library:browse-editions", (event) => {
  openCategoryEditions((event as CustomEvent).detail.button);
});

async function openCategoryEditions(button: HTMLButtonElement) {
  const work = button.dataset.work || "";
  const title = button.dataset.title || "";
  const author = button.dataset.author || "";
  const params = new URLSearchParams();
  if (work) params.set("work", work);
  else {
    params.set("title", title);
    if (author) params.set("author", author);
  }
  const preferredEdition = button.dataset.editionKey || "";
  const language = button.dataset.editionLanguage || "";
  if (preferredEdition) params.set("preferred_edition", preferredEdition);
  if (language) params.set("language", language);

  const requestId = ++editionRequestId;
  button.disabled = true;
  try {
    const response = await fetch(`/api/book-editions.json?${params}`);
    const data = await response.json();
    if (data.searchUnavailable) {
      showCategoryEditionUnavailable(title);
      return;
    }
    const editions = Array.isArray(data.editions) ? data.editions : [];
    const editionCount = Number(data.totalCount) || editions.length || Number(button.dataset.editionCount) || 0;
    if (editionCount > 0) {
      button.dataset.editionCount = String(editionCount);
      button.textContent = `Browse editions (${editionCount})`;
    }

    if (requestId !== editionRequestId) return;

    categoryEditionDialog.innerHTML = "";
    const header = document.createElement("div");
    header.className = "edition-dialog-header";
    const heading = document.createElement("h3");
    heading.textContent = `Editions of ${title}`;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "edition-dialog-close";
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", () => categoryEditionDialog.close());
    header.append(heading, closeButton);
    categoryEditionDialog.appendChild(header);

    const summary = document.createElement("p");
    summary.className = "edition-summary";
    const filterRow = document.createElement("div");
    filterRow.className = "edition-filter-row";
    const languageFilter = document.createElement("select");
    languageFilter.className = "edition-language-filter";
    languageFilter.setAttribute("aria-label", "Filter editions by language");
    const allLanguagesOption = document.createElement("option");
    allLanguagesOption.value = "";
    allLanguagesOption.textContent = "All languages";
    languageFilter.appendChild(allLanguagesOption);
    const editionLanguageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
    const normalizeEditionLanguage = (code: string) =>
      ["und", "unknown", "unknown language"].includes(code.trim().toLowerCase())
        ? "unknown"
        : code.trim().toLowerCase();
    const getEditionLanguageName = (code: string) => {
      if (code === "unknown") return "Unknown";
      try {
        return editionLanguageNames.of(code) || code.toUpperCase();
      } catch {
        return code.toUpperCase();
      }
    };
    const editionLanguages: string[] = [];
    editions.forEach((edition: any) => {
      const code = normalizeEditionLanguage(String(edition.language || ""));
      if (code && !editionLanguages.includes(code)) editionLanguages.push(code);
    });
    editionLanguages.sort((first, second) => {
        if (first === "unknown language") return 1;
        if (first === "unknown") return 1;
        if (second === "unknown") return -1;
        return getEditionLanguageName(first).localeCompare(getEditionLanguageName(second));
      });
    editionLanguages.forEach((code) => {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = getEditionLanguageName(code);
      languageFilter.appendChild(option);
    });
    languageFilter.value = "";
    const sortFilter = document.createElement("select");
    sortFilter.className = "edition-language-filter edition-sort-filter";
    sortFilter.setAttribute("aria-label", "Sort editions");
    [["", "Suggested order"], ["newest", "Newest first"], ["oldest", "Oldest first"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      sortFilter.appendChild(option);
    });
    filterRow.append(summary, sortFilter, languageFilter);
    // Open Library dates are free text ("2003", "December 1, 2003"); undated editions sort last.
    const editionReleaseTime = (edition: any) => {
      const text = String(edition.pubDate || "");
      const parsed = Date.parse(text);
      if (Number.isFinite(parsed)) return parsed;
      const year = text.match(/\b(1[5-9]|20)\d{2}\b/)?.[0];
      return year ? Date.UTC(Number(year), 0, 1) : null;
    };
    const getVisibleEditionList = () => {
      const filtered = editions.filter((edition: any) =>
        !languageFilter.value || normalizeEditionLanguage(String(edition.language || "")) === languageFilter.value,
      );
      if (!sortFilter.value) return filtered;
      const direction = sortFilter.value === "newest" ? -1 : 1;
      return filtered
        .map((edition: any, index: number) => ({ edition, index, time: editionReleaseTime(edition) }))
        .sort((first: any, second: any) => {
          if (first.time === null || second.time === null) {
            return (first.time === null ? 1 : 0) - (second.time === null ? 1 : 0) || first.index - second.index;
          }
          return (first.time - second.time) * direction || first.index - second.index;
        })
        .map(({ edition }: any) => edition);
    };

    const list = document.createElement("div");
    list.className = "edition-list";
    const pageSize = 12;
    let currentEditionPage = 1;
    const pagination = document.createElement("div");
    pagination.className = "edition-pagination";
    pagination.hidden = true;
    const previousPageButton = document.createElement("button");
    previousPageButton.type = "button";
    previousPageButton.textContent = "Previous";
    previousPageButton.setAttribute("aria-label", "Previous editions page");
    const pageJump = document.createElement("form");
    pageJump.className = "edition-page-jump";
    const pageInputLabel = document.createElement("label");
    pageInputLabel.htmlFor = "shelf-edition-page-input";
    pageInputLabel.textContent = "Go to page";
    const pageInput = document.createElement("input");
    pageInput.id = "shelf-edition-page-input";
    pageInput.type = "number";
    pageInput.min = "1";
    pageInput.step = "1";
    pageInput.inputMode = "numeric";
    const pageCountLabel = document.createElement("span");
    const pageJumpButton = document.createElement("button");
    pageJumpButton.type = "submit";
    pageJumpButton.textContent = "Go";
    pageJumpButton.formNoValidate = true;
    pageJump.append(pageInputLabel, pageInput, pageCountLabel, pageJumpButton);
    const nextPageButton = document.createElement("button");
    nextPageButton.type = "button";
    nextPageButton.textContent = "Next";
    nextPageButton.setAttribute("aria-label", "Next editions page");
    pagination.append(previousPageButton, pageJump, nextPageButton);
    const preview = document.createElement("section");
    preview.className = "category-edition-preview";
    preview.hidden = true;
    let listScrollPosition = 0;

    const isEditionInLists = (editionKey: string) =>
      localBooks.some((book) => book.editionKey === editionKey) ||
      Array.from(document.querySelectorAll<HTMLElement>("[data-content-book][data-edition-key]"))
        .some((card) => card.dataset.editionKey === editionKey);

    const showEditionPreview = (edition: any) => {
      const backButton = document.createElement("button");
      backButton.type = "button";
      backButton.className = "category-edition-preview-back";
      backButton.textContent = "Back to editions";
      backButton.addEventListener("click", () => {
        backButton.replaceWith(heading);
        preview.hidden = true;
        filterRow.hidden = false;
        list.hidden = false;
        renderEditionOptions();
        list.scrollTop = listScrollPosition;
      });

      const body = document.createElement("div");
      body.className = "category-edition-preview-body";
      const coverUrl = String(cachedCoverUrl(edition.coverImage) || "");
      if (coverUrl) {
        const cover = document.createElement("img");
        cover.className = "category-edition-preview-cover";
        cover.alt = `Cover of ${edition.title}`;
        cover.referrerPolicy = "no-referrer";
        const zoomButton = createCoverZoomButton(cover);
        let triedStandardCover = false;
        cover.onerror = () => {
          if (!triedStandardCover && cover.src !== coverUrl) {
            triedStandardCover = true;
            cover.src = coverUrl;
            return;
          }
          const placeholder = document.createElement("div");
          placeholder.className = "category-edition-preview-cover category-book-detail-no-cover";
          placeholder.textContent = "No cover available";
          zoomButton.replaceWith(placeholder);
        };
        cover.src = coverUrl.replace(/-M\.jpg$/, "-L.jpg");
        body.appendChild(zoomButton);
      } else {
        const placeholder = document.createElement("div");
        placeholder.className = "category-edition-preview-cover category-book-detail-no-cover";
        placeholder.textContent = "No cover available";
        body.appendChild(placeholder);
      }

      const details = document.createElement("div");
      details.className = "category-edition-preview-details";
      const editionTitle = document.createElement("h4");
      editionTitle.textContent = edition.title;
      details.appendChild(editionTitle);
      if (edition.subtitle) {
        const subtitle = document.createElement("p");
        subtitle.className = "category-edition-preview-subtitle";
        subtitle.textContent = edition.subtitle;
        details.appendChild(subtitle);
      }

      const authorText = document.createElement("p");
      authorText.className = "category-book-detail-author";
      authorText.textContent = author || "Not listed";
      details.appendChild(authorText);

      const metadata = document.createElement("dl");
      metadata.className = "category-edition-preview-meta";
      const pubDate = Array.isArray(edition.pubDate)
        ? edition.pubDate.filter(Boolean).join(", ")
        : String(edition.pubDate || "Unknown");
      const metadataItems: Array<[string, string]> = [
        ["Language", getDetailLanguageName(String(edition.language || ""))],
        ["Published", pubDate],
        ["Publisher", String(edition.publisher || "Unknown")],
        ["ISBN", String(edition.isbn || "Not listed")],
        ["Digital copy", edition.hasDigitalCopy ? "Available" : "Not listed"],
      ];
      metadataItems.forEach(([label, value]) => {
        const item = document.createElement("div");
        const term = document.createElement("dt");
        term.textContent = label;
        const description = document.createElement("dd");
        description.textContent = value;
        item.append(term, description);
        metadata.appendChild(item);
      });
      details.appendChild(metadata);

      const openLink = document.createElement("a");
      const editionActions = document.createElement("div");
      editionActions.className = "category-edition-actions";
      openLink.className = "category-edition-open-link";
      openLink.href = edition.url;
      openLink.target = "_blank";
      openLink.rel = "noopener noreferrer";
      openLink.textContent = "Open in Open Library";
      editionActions.appendChild(openLink);

      const editionBook = {
        key: edition.key,
        workKey: work,
        editionKey: edition.key,
        editionUrl: edition.url,
        title: edition.title || title,
        subtitle: edition.subtitle || "",
        author,
        pubDate: Array.isArray(edition.pubDate)
          ? edition.pubDate.filter(Boolean).join(", ")
          : String(edition.pubDate || ""),
        publisher: edition.publisher || "",
        isbn: edition.isbn || "",
        editionLanguage: edition.language || "",
        editionHeroImage: edition.coverImage || "",
        heroImage: button.dataset.heroImage || edition.coverImage || "",
        editionCount,
      };
      const savedEdition = localBooks.find((book) =>
        normalizeEditionId(book.editionKey || "") === normalizeEditionId(edition.key),
      );
      const contentEdition = Array.from(document.querySelectorAll<HTMLElement>(
        "[data-content-book][data-edition-key]",
      )).find((card) =>
        normalizeEditionId(card.dataset.editionKey || "") === normalizeEditionId(edition.key),
      );
      let currentStatus = savedEdition?.status || contentEdition?.dataset.status || null;
      let hasLocalSavedEdition = Boolean(savedEdition);
      const shelfControl = document.createElement("div");
      shelfControl.className = `shelf-control${currentStatus ? " is-saved" : ""}`;
      const primaryButton = document.createElement("button");
      primaryButton.type = "button";
      primaryButton.className = "shelf-primary";
      const toggleButton = document.createElement("button");
      toggleButton.type = "button";
      toggleButton.className = "shelf-toggle";
      toggleButton.setAttribute("aria-label", "Choose a reading list");
      toggleButton.setAttribute("aria-haspopup", "menu");
      toggleButton.setAttribute("aria-expanded", "false");
      toggleButton.textContent = "▾";
      const shelfMenu = document.createElement("div");
      shelfMenu.className = "shelf-menu";
      shelfMenu.setAttribute("role", "menu");
      shelfMenu.hidden = true;
      const updateEditionShelfControl = (status: string | null) => {
        currentStatus = status;
        details.querySelector(".book-rating")?.remove();
        const ratedEdition = localBooks.find((book) =>
          normalizeEditionId(book.editionKey || "") === normalizeEditionId(edition.key),
        );
        if (status === "Read" && ratedEdition) details.appendChild(ratingControlForBook(ratedEdition));
        const shelf = shelfDefinitions.find((item) => item.status === status);
        primaryButton.textContent = `${status ? "✓ " : ""}${shelf?.label || "Plan to Read"}`;
        primaryButton.title = status ? "Remove from My Lists" : "Add to Plan to Read";
        shelfControl.classList.toggle("is-saved", Boolean(status));
        shelfMenu.querySelectorAll<HTMLButtonElement>("[data-status]").forEach((option) => {
          if (option.dataset.status === status) option.setAttribute("aria-current", "true");
          else option.removeAttribute("aria-current");
        });
      };
      const saveEditionToShelf = (status: string) => {
        if (!isShelfStatus(status)) return;
        window.dispatchEvent(new CustomEvent("library:book-shelf-changed", {
          detail: { ...editionBook, status, dateAdded: Date.now() },
        }));
        hasLocalSavedEdition = true;
        deleteButton.hidden = false;
        updateEditionShelfControl(status);
        shelfMenu.hidden = true;
        toggleButton.setAttribute("aria-expanded", "false");
      };
      shelfDefinitions.forEach((shelf) => {
        const option = document.createElement("button");
        option.type = "button";
        option.setAttribute("role", "menuitem");
        option.dataset.status = shelf.status;
        option.textContent = shelf.label;
        option.addEventListener("click", () => saveEditionToShelf(shelf.status));
        shelfMenu.appendChild(option);
      });
      const deleteButton = document.createElement("button");
      deleteButton.type = "button";
      deleteButton.className = "category-edition-delete";
      deleteButton.textContent = "Delete";
      deleteButton.setAttribute("aria-label", "Delete from My Lists");
      deleteButton.title = "Delete from My Lists";
      deleteButton.hidden = !hasLocalSavedEdition;
      const removeEditionFromShelf = () => {
        if (!hasLocalSavedEdition) return;
        window.dispatchEvent(new CustomEvent("library:book-removed", { detail: editionBook }));
        hasLocalSavedEdition = false;
        deleteButton.hidden = true;
        updateEditionShelfControl(contentEdition?.dataset.status || null);
        shelfMenu.hidden = true;
        toggleButton.setAttribute("aria-expanded", "false");
      };
      deleteButton.addEventListener("click", removeEditionFromShelf);
      shelfControl.addEventListener("library:shelf-sync", () => {
        const saved = localBooks.find((book) => isSameBook(book, editionBook));
        hasLocalSavedEdition = Boolean(saved);
        deleteButton.hidden = !hasLocalSavedEdition;
        updateEditionShelfControl(saved?.status || (contentEdition?.isConnected ? contentEdition.dataset.status : null) || null);
      });
      const toggleEditionShelfMenu = () => {
        const shouldOpen = shelfMenu.hidden;
        document.querySelectorAll<HTMLElement>(".shelf-menu").forEach((menu) => {
          menu.hidden = true;
        });
        document.querySelectorAll<HTMLButtonElement>(".shelf-toggle").forEach((toggle) => {
          toggle.setAttribute("aria-expanded", "false");
        });
        shelfMenu.hidden = !shouldOpen;
        toggleButton.setAttribute("aria-expanded", String(shouldOpen));
      };
      primaryButton.addEventListener("click", (event) => {
        if (!currentStatus) {
          saveEditionToShelf("Plan to Read");
          return;
        }
        event.stopPropagation();
        removeEditionFromShelf();
      });
      toggleButton.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleEditionShelfMenu();
      });
      shelfControl.append(primaryButton, toggleButton, shelfMenu);
      updateEditionShelfControl(currentStatus);
      const shelfActions = document.createElement("div");
      shelfActions.className = "category-edition-shelf-actions";
      shelfActions.append(shelfControl, deleteButton);
      editionActions.appendChild(shelfActions);
      details.appendChild(editionActions);
      body.appendChild(details);

      heading.replaceWith(backButton);
      preview.replaceChildren(body);
      listScrollPosition = list.scrollTop;
      filterRow.hidden = true;
      list.hidden = true;
      pagination.hidden = true;
      preview.hidden = false;
    };

    const renderEditionOptions = () => {
      const filteredEditions = getVisibleEditionList();
      const pageCount = Math.max(1, Math.ceil(filteredEditions.length / pageSize));
      const visibleEditions = filteredEditions.slice(
        (currentEditionPage - 1) * pageSize,
        currentEditionPage * pageSize,
      );
      const languageName = languageFilter.value ? getEditionLanguageName(languageFilter.value) : "";
      const languageCountLabel = languageName === "Unknown"
        ? `${filteredEditions.length} editions with unknown language`
        : `${filteredEditions.length} ${languageName} editions`;
      summary.textContent = pageCount > 1
        ? `Showing ${(currentEditionPage - 1) * pageSize + 1}–${Math.min(currentEditionPage * pageSize, filteredEditions.length)} of ${languageFilter.value ? languageCountLabel : `${editionCount} editions`}.`
        : languageName
          ? languageName === "Unknown"
            ? `${filteredEditions.length} editions with unknown language found.`
            : `${filteredEditions.length} ${languageName} ${filteredEditions.length === 1 ? "edition" : "editions"} found.`
          : editions.length === 1
            ? "1 edition found."
            : `${editions.length} editions found.`;
      pagination.hidden = pageCount <= 1;
      previousPageButton.disabled = currentEditionPage <= 1;
      nextPageButton.disabled = currentEditionPage >= pageCount;
      pageInput.max = String(pageCount);
      pageInput.value = String(currentEditionPage);
      pageCountLabel.textContent = `of ${pageCount}`;
      list.innerHTML = "";

      if (visibleEditions.length === 0) {
        const empty = document.createElement("p");
        empty.textContent = "No editions found.";
        list.appendChild(empty);
        return;
      }

      visibleEditions.forEach((edition: any) => {
        const option = document.createElement("button");
        option.type = "button";
        option.className = "edition-option";
        const cover = edition.coverImage
          ? document.createElement("img")
          : document.createElement("div");
        if (edition.coverImage) {
          (cover as HTMLImageElement).alt = "";
          (cover as HTMLImageElement).addEventListener("error", () => {
            const placeholder = document.createElement("div");
            placeholder.className = "edition-option-no-cover";
            placeholder.textContent = "No cover";
            cover.replaceWith(placeholder);
          }, { once: true });
          (cover as HTMLImageElement).src = String(cachedCoverUrl(edition.coverImage));
        } else {
          cover.className = "edition-option-no-cover";
          cover.textContent = "No cover";
        }
        const details = document.createElement("span");
        const editionTitle = document.createElement("strong");
        editionTitle.textContent = edition.subtitle
          ? `${edition.title}: ${edition.subtitle}`
          : edition.title;
        const metadata = document.createElement("span");
        metadata.textContent = [edition.language, edition.pubDate, edition.publisher]
          .filter(Boolean)
          .join(" · ");
        details.append(editionTitle, metadata);
        const saved = isEditionInLists(edition.key);
        const status = document.createElement("span");
        status.className = "edition-choice-label";
        status.textContent = saved ? "✓ Added" : "View details";
        option.append(cover, details, status);
        option.addEventListener("click", () => showEditionPreview(edition));
        list.appendChild(option);
      });
    };

    previousPageButton.addEventListener("click", () => {
      if (currentEditionPage <= 1) return;
      currentEditionPage--;
      renderEditionOptions();
      list.scrollTop = 0;
    });
    nextPageButton.addEventListener("click", () => {
      const filteredCount = getVisibleEditionList().length;
      if (currentEditionPage >= Math.ceil(filteredCount / pageSize)) return;
      currentEditionPage++;
      renderEditionOptions();
      list.scrollTop = 0;
    });
    [languageFilter, sortFilter].forEach((filter) => filter.addEventListener("change", () => {
      currentEditionPage = 1;
      renderEditionOptions();
      list.scrollTop = 0;
    }));
    pageJump.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!pageInput.value.trim()) return;
      const requestedPage = Number(pageInput.value);
      const filteredCount = getVisibleEditionList().length;
      const pageCount = Math.max(1, Math.ceil(filteredCount / pageSize));
      currentEditionPage = Math.max(1, Math.min(pageCount, Math.trunc(requestedPage)));
      renderEditionOptions();
      list.scrollTop = 0;
    });
    renderEditionOptions();

    categoryEditionDialog.appendChild(filterRow);
    categoryEditionDialog.appendChild(list);
    categoryEditionDialog.appendChild(preview);
    categoryEditionDialog.appendChild(pagination);
    categoryEditionDialog.showModal();
  } catch {
    showCategoryEditionUnavailable(title);
  } finally {
    button.disabled = false;
  }
}

document.addEventListener("click", (event) => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>(
    ".category-edition-button",
  );
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  openCategoryEditions(button);
});

function persistPanel(
  target: string,
  query?: string,
  authorOnly = false,
  authorKey = "",
  authorExact = false,
) {
  const params = new URLSearchParams(window.location.search);
  params.set("panel", target);
  if (query) {
    params.set("query", query);
  } else {
    params.delete("query");
  }
  if (authorOnly) {
    params.set("author", "1");
  } else {
    params.delete("author");
  }
  if (authorKey) {
    params.set("author_key", authorKey);
  } else {
    params.delete("author_key");
  }
  if (authorExact) {
    params.set("author_exact", "1");
  } else {
    params.delete("author_exact");
  }
  const urlQuery = params.toString();
  window.history.replaceState(
    null,
    "",
    `${window.location.pathname}${urlQuery ? `?${urlQuery}` : ""}`,
  );
}

const pageParams = new URLSearchParams(window.location.search);
const initialPanel = pageParams.get("panel");
if (initialPanel && document.getElementById(initialPanel)) {
  activatePanel(initialPanel);
}

buttons.forEach((btn) => {
  btn.addEventListener("click", () => {
    const target = btn.getAttribute("data-target");

    if (target) {
      clearSearchInputs();
      activatePanel(target);
      persistPanel(target);
    }
  });
});

document.querySelectorAll<HTMLAnchorElement>("[data-book-link]").forEach(
  (link) => {
    link.addEventListener("click", () => {
      const activePanel = document.querySelector<HTMLElement>(
        ".category-panel.active",
      );
      const filterInput = activePanel?.querySelector<HTMLInputElement>(
        ".search-input",
      );
      const sortSelect = activePanel?.querySelector<HTMLSelectElement>(
        ".sort-select",
      );
      const detailParams = new URLSearchParams();

      if (activePanel?.id) {
        detailParams.set("returnPanel", activePanel.id);
      }
      if (filterInput?.value) {
        detailParams.set("returnFilter", filterInput.value);
      }
      if (sortSelect?.value && sortSelect.value !== "title-asc") {
        detailParams.set("returnSort", sortSelect.value);
      }
      detailParams.set("returnScroll", String(window.scrollY));

      link.href = `${link.href.split("?")[0]}?${detailParams}`;
    });
  },
);

const libraryTitleCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
const intlLanguageNames = new Intl.DisplayNames(["en"], { type: "language", fallback: "none" });
panels.forEach((panel) => {
  const searchInput = panel.querySelector(
    ".search-input",
  ) as HTMLInputElement;
  const sortSelect = panel.querySelector(
    ".sort-select",
  ) as HTMLSelectElement;
  const languageSelect = panel.querySelector(
    ".language-select",
  ) as HTMLSelectElement;
  const resetFiltersButton = panel.querySelector(
    ".reset-filters-button",
  ) as HTMLButtonElement;
  const clearFilterButton = panel.querySelector<HTMLButtonElement>(".filter-clear-button");
  const readableOnlyCheckbox = panel.querySelector<HTMLInputElement>(".readable-only-checkbox");
  const grid = panel.querySelector(".cards-grid") as HTMLElement;
  const noMatchMsg = panel.querySelector(".no-match-msg") as HTMLElement;
  let readabilityStatus: "" | "checking" | "failed" = "";
  let lastSortValue = "";
  let sortedCards: HTMLElement[] = [];
  let languageOptionsSignature = "";
  const searchFieldsCache = new WeakMap<HTMLElement, { source: string[]; words: string[][] }>();

  function searchableWords(card: HTMLElement) {
    const source = [card.dataset.title || "", card.dataset.subtitle || "", card.dataset.author || ""];
    const cached = searchFieldsCache.get(card);
    if (cached && source.every((value, index) => value === cached.source[index])) return cached.words;
    const words = source.map((field) =>
      normalizeSearchText(field).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean),
    );
    searchFieldsCache.set(card, { source, words });
    return words;
  }

  if (!searchInput || !sortSelect || !languageSelect || !grid) return;

  if (panel.id === pageParams.get("panel")) {
    searchInput.value = pageParams.get("filter") || "";
    sortSelect.value = pageParams.get("sort") || "date-added-desc";
  }

  function updatePanel() {
    const query = searchInput.value.trim().toLowerCase();
    const normalizedIsbnQuery = searchInput.value.trim()
      .replace(/^ISBN(?:-1[03])?\s*[:#]?\s*/i, "")
      .replace(/[\s-]/g, "")
      .toUpperCase();
    const queryTerms = normalizeSearchText(query).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
    const isWithinOneEdit = (first: string, second: string) => {
      if (Math.abs(first.length - second.length) > 1) return false;
      let firstIndex = 0;
      let secondIndex = 0;
      let edits = 0;
      while (firstIndex < first.length && secondIndex < second.length) {
        if (first[firstIndex] === second[secondIndex]) {
          firstIndex++;
          secondIndex++;
          continue;
        }
        if (++edits > 1) return false;
        if (first.length === second.length) {
          firstIndex++;
          secondIndex++;
        } else if (first.length > second.length) {
          firstIndex++;
        } else {
          secondIndex++;
        }
      }
      return edits + (first.length - firstIndex) + (second.length - secondIndex) <= 1;
    };
    const sortVal = sortSelect.value;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".card"));
    const originalOrder = cards.slice();
    const textMatches = new Map<HTMLElement, boolean>();
    cards.forEach((card) => {
      const isbn = String(card.dataset.isbn || "").replace(/[\s-]/g, "").toUpperCase();
      const matchesIsbn = normalizedIsbnQuery.length >= 10 && isbn.includes(normalizedIsbnQuery);
      const searchableFields = searchableWords(card);
      const matchesText = queryTerms.length === 0 || searchableFields.some((words) => {
        return words.some((_, startIndex) => queryTerms.every((term, termIndex) => {
          const word = words[startIndex + termIndex];
          if (!word) return false;
          return word === term
            || (termIndex === queryTerms.length - 1 && word.startsWith(term))
            || (term.length >= 6 && isWithinOneEdit(word, term));
        }));
      })
        || matchesIsbn;
      textMatches.set(card, matchesText);
    });
    cards.forEach((card) => {
      if (isKnownEditionLanguage(card.dataset.language)) return;
      const cachedLanguage = editionLanguageCache[normalizeEditionId(card.dataset.editionKey || "")];
      card.dataset.language = isKnownEditionLanguage(cachedLanguage)
        ? cachedLanguage
        : cachedLanguage === "unknown" ? "unknown" : "";
    });
    const selectedLanguage = languageSelect.value;
    const languageCounts = new Map<string, number>();
    let textMatchCount = 0;
    cards.forEach((card) => {
      if (!textMatches.get(card)) return;
      textMatchCount++;
      const language = card.dataset.language
        || (normalizeEditionId(card.dataset.editionKey || "") ? "unverified" : "unknown");
      languageCounts.set(language, (languageCounts.get(language) || 0) + 1);
    });
    const languageNames: Record<string, string> = {
      cpf: "French-based Creole", mul: "Multiple languages", tib: "Tibetan", tlh: "Klingon",
      und: "Unknown language", zxx: "No linguistic content",
    };
    const getLanguageName = (code: string) => {
      if (languageNames[code]) return languageNames[code];
      try {
        return intlLanguageNames.of(code) || code.toUpperCase();
      } catch {
        return code.toUpperCase();
      }
    };
    const nextLanguageOptionsSignature = JSON.stringify([...languageCounts].sort(([a], [b]) => a.localeCompare(b)));
    if (nextLanguageOptionsSignature !== languageOptionsSignature) {
      const languages = [...languageCounts.keys()]
        .filter((language) => language !== "unknown" && language !== "unverified")
        .sort((a, b) => getLanguageName(a).localeCompare(getLanguageName(b)));
      languageSelect.innerHTML = `<option value="">All languages (${textMatchCount})</option>`;
      languages.forEach((code) => {
        const option = document.createElement("option");
        option.value = code;
        option.textContent = `${getLanguageName(code)} (${languageCounts.get(code)})`;
        languageSelect.appendChild(option);
      });
      const unknownCount = languageCounts.get("unknown") || 0;
      const unverifiedCount = languageCounts.get("unverified") || 0;
      if (unknownCount > 0) {
        const option = document.createElement("option");
        option.value = "unknown";
        option.textContent = `Unknown language (${unknownCount})`;
        languageSelect.appendChild(option);
      }
      if (unverifiedCount > 0) {
        const option = document.createElement("option");
        option.value = "unverified";
        option.textContent = `Unverified (${unverifiedCount})`;
        languageSelect.appendChild(option);
      }
      languageSelect.disabled = cards.length === 0;
      languageSelect.value = [
        ...languages,
        ...(unknownCount > 0 ? ["unknown"] : []),
        ...(unverifiedCount > 0 ? ["unverified"] : []),
      ].includes(selectedLanguage)
        ? selectedLanguage
        : "";
      languageOptionsSignature = nextLanguageOptionsSignature;
    }
    const readableOnly = Boolean(readableOnlyCheckbox?.checked);
    resetFiltersButton.disabled = !query
      && sortVal === "date-added-desc"
      && !languageSelect.value
      && !readableOnly;
    if (clearFilterButton) clearFilterButton.hidden = searchInput.value.length === 0;
    const language = languageSelect.value;

    let visibleCount = 0;

    cards.forEach((card) => {
      const matchesText = textMatches.get(card);
      const matchesLanguage = !language
        || (language === "unknown"
          ? card.dataset.language === "unknown"
            || (!card.dataset.language && !normalizeEditionId(card.dataset.editionKey || ""))
          : language === "unverified"
            ? !card.dataset.language && Boolean(normalizeEditionId(card.dataset.editionKey || ""))
          : card.dataset.language === language);
      const matchesReadable = !readableOnly
        || cachedReadability(normalizeEditionId(card.dataset.editionKey || "")) === true;
      const matches = matchesText && matchesLanguage && matchesReadable;

      if (matches) {
        if (card.style.display !== "flex") card.style.display = "flex";
        visibleCount++;
      } else {
        if (card.style.display !== "none") card.style.display = "none";
      }
    });

    if (noMatchMsg) {
      noMatchMsg.style.display =
        visibleCount === 0 && cards.length > 0 ? "block" : "none";
      noMatchMsg.textContent = readableOnly && readabilityStatus === "checking"
        ? "Checking which books are readable..."
        : readableOnly && readabilityStatus === "failed"
          ? "Couldn't check which books are readable. Open Library may be unavailable; try again later."
          : readableOnly ? "No readable books found." : "No matching books found.";
    }

    if (sortVal === lastSortValue && cards.length === sortedCards.length
      && cards.every((card, index) => card === sortedCards[index])) return;

    cards.sort((a, b) => {
      const titleA = a.dataset.title || "";
      const titleB = b.dataset.title || "";
      const yearA = parseInt(a.dataset.year || "0", 10);
      const yearB = parseInt(b.dataset.year || "0", 10);
      const dateAddedA = Number(a.dataset.dateAdded) || 0;
      const dateAddedB = Number(b.dataset.dateAdded) || 0;

      if (sortVal === "date-added-desc" || sortVal === "date-added-asc") {
        if (!dateAddedA && dateAddedB) return 1;
        if (dateAddedA && !dateAddedB) return -1;
        if (dateAddedA !== dateAddedB) {
          return sortVal === "date-added-desc"
            ? dateAddedB - dateAddedA
            : dateAddedA - dateAddedB;
        }
      }

      if (sortVal === "title-asc") {
        const titleComparison = libraryTitleCollator.compare(titleA, titleB);
        const subtitleComparison = libraryTitleCollator.compare(a.dataset.subtitle || "", b.dataset.subtitle || "");
        return titleComparison || subtitleComparison;
      }
      if (sortVal === "title-desc") {
        const titleComparison = libraryTitleCollator.compare(titleB, titleA);
        const subtitleComparison = libraryTitleCollator.compare(b.dataset.subtitle || "", a.dataset.subtitle || "");
        return titleComparison || subtitleComparison;
      }
      if (sortVal === "year-desc") return yearB - yearA;
      if (sortVal === "year-asc") return yearA - yearB;
      return 0;
    });

    if (cards.some((card, index) => card !== originalOrder[index])) {
      const sortedCards = document.createDocumentFragment();
      cards.forEach((card) => sortedCards.appendChild(card));
      grid.appendChild(sortedCards);
    }
    lastSortValue = sortVal;
    sortedCards = cards;
  }

  async function loadMissingEditionLanguages() {
    if (languageLoadPromise) return languageLoadPromise;
    if (Date.now() - lastLanguageLoadAt < 30000) return;
    const cards = Array.from(grid.querySelectorAll<HTMLElement>(".card"));
    const editionIds = [...new Set(cards
      .map((card) => normalizeEditionId(card.dataset.editionKey || ""))
      .filter((editionId) => editionId && !editionLanguageCache[editionId]))];
    if (editionIds.length === 0) return;
    const batchSize = 40;
    lastLanguageLoadAt = Date.now();

    languageLoadPromise = (async () => {
      for (let offset = 0; offset < editionIds.length; offset += batchSize) {
        try {
          const response = await fetch("/api/edition-languages.json", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ editionKeys: editionIds.slice(offset, offset + batchSize) }),
          });
          if (!response.ok) continue;
          const data = await response.json();
          Object.assign(editionLanguageCache, data.languages || {});
          (data.resolved || []).forEach((editionId: string) => {
            if (!editionLanguageCache[editionId]) editionLanguageCache[editionId] = "unknown";
          });
          localStorage.setItem(editionLanguageCacheKey, JSON.stringify(editionLanguageCache));
          cards.forEach((card) => {
            const editionId = normalizeEditionId(card.dataset.editionKey || "");
            if (editionId && editionLanguageCache[editionId]) {
              card.dataset.language = editionLanguageCache[editionId];
            }
          });
          let savedBooksChanged = false;
          localBooks.forEach((book) => {
            const editionId = normalizeEditionId(book.editionKey || "");
            if (editionId && editionLanguageCache[editionId] && !isKnownEditionLanguage(book.editionLanguage)) {
              book.editionLanguage = editionLanguageCache[editionId];
              savedBooksChanged = true;
            }
          });
          if (savedBooksChanged) saveLocalBooksWithoutPush();
          updatePanel();
        } catch {
          break;
        }
      }
    })();
    try {
      await languageLoadPromise;
    } finally {
      languageLoadPromise = null;
    }
  }

  searchInput.addEventListener("input", updatePanel);
  clearFilterButton?.addEventListener("click", () => {
    searchInput.value = "";
    updatePanel();
    searchInput.focus();
  });
  sortSelect.addEventListener("change", updatePanel);
  languageSelect.addEventListener("change", updatePanel);
  async function checkReadableBooks() {
    if (!readableOnlyCheckbox?.checked) return;
    const editionIds = Array.from(grid.querySelectorAll<HTMLElement>(".card"))
      .map((card) => normalizeEditionId(card.dataset.editionKey || ""))
      .filter(Boolean);
    if (editionIds.every((id) => cachedReadability(id) !== null)) {
      readabilityStatus = "";
      return;
    }
    readabilityStatus = "checking";
    updatePanel();
    const loaded = await loadReadableEditions(editionIds);
    readabilityStatus = loaded ? "" : "failed";
    updatePanel();
  }
  readableOnlyCheckbox?.addEventListener("change", () => {
    updatePanel();
    void checkReadableBooks();
  });
  resetFiltersButton.addEventListener("click", () => {
    searchInput.value = "";
    sortSelect.value = "date-added-desc";
    languageSelect.value = "";
    if (readableOnlyCheckbox) readableOnlyCheckbox.checked = false;
    readabilityStatus = "";
    updatePanel();
    searchInput.focus();
  });
  updatePanel();
  panelRefreshers.set(panel.id, () => {
    lastSortValue = "";
    updatePanel();
    void checkReadableBooks();
  });
  panelLanguageLoaders.set(panel.id, () => { void loadMissingEditionLanguages(); });
  if (panel.classList.contains("active")) void loadMissingEditionLanguages();

  const batchControls = panel.querySelector<HTMLElement>(".batch-controls");
  if (!batchControls) return;

  const selectionToggle = batchControls.querySelector<HTMLButtonElement>(".selection-toggle")!;
  const batchActions = batchControls.querySelector<HTMLElement>(".batch-actions")!;
  const selectAll = batchControls.querySelector<HTMLInputElement>(".select-all-checkbox")!;
  const selectionCount = batchControls.querySelector<HTMLElement>(".selection-count")!;
  const destination = batchControls.querySelector<HTMLSelectElement>(".batch-destination")!;
  const moveButton = batchControls.querySelector<HTMLButtonElement>(".batch-move")!;
  const removeButton = batchControls.querySelector<HTMLButtonElement>(".batch-remove")!;

  function getSelectedBooks() {
    return Array.from(grid.querySelectorAll<HTMLInputElement>(".local-book-checkbox:checked"))
      .map((checkbox) => {
        const card = checkbox.closest<HTMLElement>(".local-book-card");
        return localBooks.find((book) => card && isSameBook(book, {
          key: card.dataset.bookKey,
          workKey: card.dataset.workKey,
          editionKey: card.dataset.editionKey,
          isbn: card.dataset.isbn,
          title: card.dataset.title,
          author: card.dataset.author,
        }));
      })
      .filter((book): book is any => Boolean(book));
  }

  function updateSelectionControls() {
    const visibleCheckboxes = Array.from(
      grid.querySelectorAll<HTMLInputElement>(".local-book-checkbox"),
    ).filter((checkbox) => checkbox.closest<HTMLElement>(".card")?.style.display !== "none");
    const selectedCount = getSelectedBooks().length;
    const selectedVisibleCount = visibleCheckboxes.filter((checkbox) => checkbox.checked).length;
    selectionCount.textContent = `${selectedCount} selected`;
    destination.disabled = selectedCount === 0;
    moveButton.disabled = selectedCount === 0;
    removeButton.disabled = selectedCount === 0;
    selectAll.checked = visibleCheckboxes.length > 0 && selectedVisibleCount === visibleCheckboxes.length;
    selectAll.indeterminate = selectedVisibleCount > 0 && selectedVisibleCount < visibleCheckboxes.length;
  }

  function setSelectionMode(enabled: boolean) {
    panel.classList.toggle("selection-mode", enabled);
    batchActions.hidden = !enabled;
    selectionToggle.textContent = enabled ? "Cancel" : "Select books";
    selectionToggle.setAttribute("aria-pressed", String(enabled));

    if (!enabled) {
      grid.querySelectorAll<HTMLInputElement>(".local-book-checkbox").forEach((checkbox) => {
        checkbox.checked = false;
      });
    }
    updateSelectionControls();
  }

  selectionToggle.addEventListener("click", () => {
    setSelectionMode(!panel.classList.contains("selection-mode"));
  });

  window.addEventListener("library:exit-selection-mode", () => {
    if (panel.classList.contains("selection-mode")) setSelectionMode(false);
  });

  searchInput.addEventListener("input", updateSelectionControls);

  selectAll.addEventListener("change", () => {
    const visibleCheckboxes = Array.from(
      grid.querySelectorAll<HTMLInputElement>(".local-book-checkbox"),
    ).filter((checkbox) => checkbox.closest<HTMLElement>(".card")?.style.display !== "none");
    visibleCheckboxes.forEach((checkbox) => {
      checkbox.checked = selectAll.checked;
    });
    updateSelectionControls();
  });

  grid.addEventListener("change", (event) => {
    if ((event.target as HTMLElement).matches(".local-book-checkbox")) {
      updateSelectionControls();
    }
  });

  grid.addEventListener("click", (event) => {
    if (!panel.classList.contains("selection-mode")) return;
    const target = event.target as HTMLElement;
    if (target.closest("button:not(.saved-book-rating), input, select, label, a, .shelf-control")) return;

    const card = target.closest<HTMLElement>(".local-book-card");
    const checkbox = card?.querySelector<HTMLInputElement>(".local-book-checkbox");
    if (!checkbox) return;

    checkbox.checked = !checkbox.checked;
    updateSelectionControls();
  });

  moveButton.addEventListener("click", () => {
    const selectedBooks = getSelectedBooks();
    if (selectedBooks.length === 0) return;

    const status = destination.value;
    const undoBatchId = `move-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setSelectionMode(false);
    selectedBooks.forEach((book) => {
      window.dispatchEvent(new CustomEvent("library:book-shelf-changed", {
        detail: {
          ...book,
          status,
          undoBatchId,
        },
      }));
    });
  });

  removeButton.addEventListener("click", () => {
    const selectedBooks = getSelectedBooks();
    if (selectedBooks.length === 0) return;
    if (selectedBooks.length > 1 && !window.confirm(`Delete ${selectedBooks.length} selected books from your reading lists?`)) return;

    const undoBatchId = `delete-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setSelectionMode(false);
    selectedBooks.forEach((book) => {
      window.dispatchEvent(new CustomEvent("library:book-removed", { detail: { ...book, undoBatchId } }));
    });
  });
});

type ShelfUndoAction = { book: any; previousBook: any; deletedIndex?: number };
type ShelfUndoNotification = {
  batchId: string;
  actions: ShelfUndoAction[];
  toast: HTMLDivElement;
  timer: number;
};
const shelfUndoNotifications: ShelfUndoNotification[] = [];
const shelfUndoStack = document.createElement("div");
shelfUndoStack.className = "shelf-undo-stack";
document.body.appendChild(shelfUndoStack);
document.addEventListener("close", () => {
  if (!shelfUndoStack.closest("dialog[open]")) document.body.appendChild(shelfUndoStack);
}, true);

function syncShelfControls() {
  document.querySelectorAll<HTMLElement>(".shelf-control").forEach((control) => {
    control.dispatchEvent(new Event("library:shelf-sync"));
  });
}

function dismissShelfUndoToast(notification: ShelfUndoNotification) {
  window.clearTimeout(notification.timer);
  notification.toast.remove();
  const index = shelfUndoNotifications.indexOf(notification);
  if (index >= 0) shelfUndoNotifications.splice(index, 1);
}

document.addEventListener("keydown", (event) => {
  if (
    event.defaultPrevented || event.repeat || event.shiftKey || event.altKey
    || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "z"
  ) return;
  const editing = event.composedPath().some((target) =>
    target instanceof HTMLElement && (
      target.isContentEditable
      || target.matches("input:not([type='checkbox']):not([type='radio']), textarea, select")
    ),
  );
  if (editing) return;
  const latest = shelfUndoNotifications.at(-1);
  const undoButton = latest?.toast.querySelector<HTMLButtonElement>("button");
  if (!undoButton) return;
  event.preventDefault();
  undoButton.click();
});

function invalidateShelfUndo(book: any) {
  [...shelfUndoNotifications].forEach((notification) => {
    if (notification.actions.some((action) => isSameBook(action.book, book))) {
      dismissShelfUndoToast(notification);
    }
  });
}

function showShelfUndoToast(book: any, previousBook: any, batchId = "", deletedIndex?: number) {
  let notification = batchId
    ? shelfUndoNotifications.find((item) => item.batchId === batchId)
    : undefined;
  if (!notification) {
    const toast = document.createElement("div");
    toast.className = "shelf-undo-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");
    notification = { batchId, actions: [], toast, timer: 0 };
    shelfUndoNotifications.push(notification);
    shelfUndoStack.appendChild(toast);
    if (shelfUndoNotifications.length > 2) dismissShelfUndoToast(shelfUndoNotifications[0]);
  }
  const currentNotification = notification;
  const { toast, actions } = currentNotification;
  actions.push({ book, previousBook, deletedIndex });
  const openDialog = document.querySelector<HTMLDialogElement>("dialog[open]");
  (openDialog || document.body).appendChild(shelfUndoStack);

  const targetShelf = shelfDefinitions.find((shelf) => shelf.status === book.status);
  const isDelete = deletedIndex !== undefined;
  const message = document.createElement("span");
  const notificationBook = isDelete ? previousBook : book;
  const subtitle = String(notificationBook.subtitle || "").trim();
  const displayTitle = subtitle
    ? `${notificationBook.title}: ${subtitle}`
    : notificationBook.title;
  if (isDelete) {
    message.textContent = actions.length > 1
      ? `${actions.length} books deleted.`
      : `Deleted "${displayTitle}".`;
  } else {
    message.textContent = actions.length > 1
      ? `${actions.length} books moved to ${targetShelf?.label || book.status}.`
      : `Moved "${displayTitle}" to ${targetShelf?.label || book.status}.`;
  }
  const undoButton = document.createElement("button");
  undoButton.type = "button";
  undoButton.textContent = "Undo";
  undoButton.title = "Undo (Ctrl+Z / Command+Z)";
  undoButton.addEventListener("click", () => {
    let restoredCount = 0;
    // Restore deletions last-first so each saved index refers to the list as it was then.
    [...actions].reverse().forEach(({ book: movedBook, previousBook: oldBook, deletedIndex: oldIndex }) => {
      if (oldIndex !== undefined) {
        if (localBooks.some((item) => isSameBook(item, oldBook))) return;
        localBooks.splice(Math.min(oldIndex, localBooks.length), 0, oldBook);
        removeMatchingContentBooks(oldBook);
        renderLocalBook(oldBook);
        restoredCount++;
        return;
      }
      const existingIndex = localBooks.findIndex((item) => isSameBook(item, movedBook));
      if (existingIndex < 0 || localBooks[existingIndex].status !== movedBook.status) return;

      const restoredBook = { ...localBooks[existingIndex], ...oldBook };
      localBooks[existingIndex] = restoredBook;
      document.querySelectorAll<HTMLElement>("[data-local-book-key]").forEach((card) => {
        const cardBook = {
          key: card.dataset.bookKey,
          workKey: card.dataset.workKey,
          editionKey: card.dataset.editionKey,
          isbn: card.dataset.isbn,
          title: card.dataset.title,
          author: card.dataset.author,
        };
        if (isSameBook(restoredBook, cardBook)) card.remove();
      });
      renderLocalBook(restoredBook);
      restoredCount++;
    });

    if (restoredCount > 0) {
      persistLocalBooks();
      updateShelfCounts();
      panelRefreshers.forEach((refreshPanel) => refreshPanel());
      syncShelfControls();
    }
    dismissShelfUndoToast(currentNotification);
  });
  toast.replaceChildren(message, undoButton);
  window.clearTimeout(currentNotification.timer);
  currentNotification.timer = window.setTimeout(() => dismissShelfUndoToast(currentNotification), 6000);
}

window.addEventListener("library:book-shelf-changed", (event) => {
  const detail = (event as CustomEvent).detail;
  if (!detail?.title || !isShelfStatus(detail.status)) return;
  const { undoBatchId = "", ...book } = detail;
  invalidateShelfUndo(book);

  const existingIndex = localBooks.findIndex((item) => isSameBook(item, book));
  const previousBook = existingIndex >= 0 ? localBooks[existingIndex] : null;
  const moved = previousBook && previousBook.status !== book.status;
  const movedDate = moved
    ? localBooks.reduce((latest, item) => item.status === book.status
      ? Math.max(latest, (Number(item.dateAdded) || 0) + 1)
      : latest, Date.now())
    : 0;
  const updatedBook = {
    ...(previousBook || {}),
    ...book,
    dateAdded: movedDate || (previousBook?.dateAdded || null)
      || book.dateAdded
      || Date.now(),
  };

  if (existingIndex >= 0) {
    localBooks[existingIndex] = updatedBook;
  } else {
    if (isLocalOnlyEdition(updatedBook, localBooks)) updatedBook.openLibraryLocalOnly = true;
    localBooks.push(updatedBook);
  }

  persistLocalBooks();
  removeMatchingContentBooks(updatedBook);
  document.querySelectorAll<HTMLElement>("[data-local-book-key]").forEach((card) => {
    const cardBook = {
      key: card.dataset.bookKey,
      workKey: card.dataset.workKey,
      editionKey: card.dataset.editionKey,
      isbn: card.dataset.isbn,
      title: card.dataset.title,
      author: card.dataset.author,
    };
    if (isSameBook(updatedBook, cardBook)) card.remove();
  });
  renderLocalBook(updatedBook);
  updateShelfCounts();
  panelRefreshers.forEach((refreshPanel) => refreshPanel());
  syncShelfControls();
  if (previousBook && previousBook.status !== updatedBook.status) {
    showShelfUndoToast(updatedBook, previousBook, undoBatchId);
  }
});

window.addEventListener("library:book-removed", (event) => {
  const { undoBatchId = "", ...book } = (event as CustomEvent).detail;
  const existingIndex = localBooks.findIndex((item) => isSameBook(item, book));
  if (existingIndex < 0) return;
  invalidateShelfUndo(book);

  const [deletedBook] = localBooks.splice(existingIndex, 1);
  persistLocalBooks();
  document.querySelectorAll<HTMLElement>("[data-local-book-key]").forEach((card) => {
    const cardBook = {
      key: card.dataset.bookKey,
      workKey: card.dataset.workKey,
      editionKey: card.dataset.editionKey,
      isbn: card.dataset.isbn,
      title: card.dataset.title,
      author: card.dataset.author,
    };
    if (isSameBook(book, cardBook)) card.remove();
  });
  updateShelfCounts();
  panelRefreshers.forEach((refreshPanel) => refreshPanel());
  syncShelfControls();
  showShelfUndoToast(deletedBook, deletedBook, undoBatchId, existingIndex);
});

document.addEventListener("click", (event) => {
  if ((event.target as HTMLElement).closest(".shelf-control")) return;
  document.querySelectorAll<HTMLElement>(".shelf-menu").forEach((menu) => {
    menu.hidden = true;
  });
  document.querySelectorAll<HTMLButtonElement>(".shelf-toggle").forEach((toggle) => {
    toggle.setAttribute("aria-expanded", "false");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") return;
  if (coverLightbox.open) {
    event.preventDefault();
    coverLightbox.close();
    return;
  }
  if (savedBookDetailDialog.open) {
    savedBookDetailDialog.close();
    return;
  }
  document.querySelectorAll<HTMLElement>(".category-panel.selection-mode").forEach((panel) => {
    panel.querySelector<HTMLButtonElement>(".selection-toggle")?.click();
  });
  document.querySelectorAll<HTMLElement>(".shelf-menu").forEach((menu) => {
    menu.hidden = true;
  });
  document.querySelectorAll<HTMLButtonElement>(".shelf-toggle").forEach((toggle) => {
    toggle.setAttribute("aria-expanded", "false");
  });
});

document.addEventListener("keydown", (event) => {
  if (event.key !== "Delete" && event.key !== "Del" && event.code !== "Delete") return;

  const target = event.target as HTMLElement;
  if (target.closest("input:not([type='checkbox']):not([type='radio']), textarea, select, [contenteditable='true']")) return;

  const activePanel = document.querySelector<HTMLElement>(
    ".category-panel.active.selection-mode",
  );
  const deleteButton = activePanel?.querySelector<HTMLButtonElement>(".batch-remove");
  if (!deleteButton || deleteButton.disabled) return;

  event.preventDefault();
  deleteButton.click();
});

const returnScroll = Number.parseInt(pageParams.get("scroll") || "", 10);
if (Number.isFinite(returnScroll)) {
  requestAnimationFrame(() => window.scrollTo(0, returnScroll));
}
