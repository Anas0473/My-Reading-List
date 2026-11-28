# My Reading List: technical notes

Detailed behavior and setup notes. For an overview, see the [README](../README.md).

## Reading list controls

Library filtering ignores straight and curly apostrophes and common transliteration
marks in titles, subtitles and authors. For example, pasted `Qur’an`, saved `Qur'an`
and unpunctuated `Quran` match each other. Case-insensitive and accent-insensitive
matching, ISBN lookup and the existing typo tolerance are preserved. Displayed
titles and saved book data are not changed.

Multiword library filters match consecutive words within a title, subtitle or
author, not scattered words across fields. For example, `the art of` matches
`The Art of Loving`, but not `The Subtle Art of Not Giving a F*ck` or the subtitle
`The New Science of a Lost Art`. Completed words match whole words; the final word
can be a prefix while typing. Punctuation separates words.

Library card rebuilds use one detached fragment per shelf and scan content cards
once per rebuild. Filtering caches normalized title, subtitle and author words
per card, refreshing them if those fields change. Language options and counts
reflect the current text or ISBN filter, independently of the selected language,
and rebuild only when those counts change. A selected language that no longer
has matches resets to All languages. Sorting runs when the selected order or cards change,
or a library refresh explicitly invalidates it. Typing still filters immediately,
with the same phrase, ISBN, language and readability matching rules.

Books in Read can be given an optional personal whole-star rating from 1 to 5
in Book details. Ratings can be changed or cleared and appear on Read cards.
They are stored per saved edition and included in website cloud sync, not sent
to Open Library. Moving a book to another shelf keeps its rating but hides the
rating controls and stars until it returns to Read. Ratings do not yet affect
recommendations.

The privacy policy is always available through a shield icon beside the
bottom sidebar account card, or beside the site title on mobile. This direct
link has a "Privacy policy" tooltip and accessible label and is independent of
sign-in, including Open Library-only connections. The sidebar
account card stays anchored at the bottom, with no extra footer below it.
The website-account dialog also shows a privacy policy link during sign-in and
sign-up, but hides this duplicate once signed in.
The desktop account and privacy link share a flat, borderless row with
a subtle shared hover background. The connected Open Library dialog uses an
unboxed account summary and sync notes rather than a nested card.

Account and sync controls sit at the bottom of the desktop sidebar. Signed-in
users see their profile picture when available, with a generic avatar otherwise.
For website accounts, the green dot indicates an active My Reading List sign-in,
not Google OAuth connection health. The account tooltip makes this distinction.
If Clerk reports a Google reconnect error, the desktop avatar instead shows an
amber exclamation badge and "Reconnect Google" status. Mobile shows "Reconnect"
with an amber dot. Clicking either warning starts Google reconnection directly,
with a visible progress message and duplicate-click protection. If Clerk requires
identity verification, its verification modal opens and successful verification
retries the connection request once before redirecting to Google. Cancellation
and errors restore the account dialog with feedback. This uses Clerk's typed
internal verification-modal API because Astro has no `useReverification` hook.
It does not sign the user out or interrupt sync. Clerk user updates clear the
warning after reconnection. No warning is inferred from a missing Google account.
Manage account uses Clerk's own profile modal, without a native modal dialog
wrapper that would make Clerk's portaled verification prompts inert.
Open Library-only users see the compact label "Open Library" with "Connected"
underneath, changing to "Syncing…" while a sync is pending or running.
On phones, account controls remain in the bottom navigation. The site uses its
default dark appearance; the background color picker has been removed.
The "Extra edition, only on this site" badge is shown only in Open Library-only
sign-in mode. Website accounts can save multiple editions without that badge;
those editions remain part of the website's cloud library.

Click an unsaved book's status button to add it to Plan to Read. Click a yellow
status button to remove the book from My Lists; use the arrow to choose a different
list. Up to two separate Undo notifications are shown for the latest actions.
Moving a book gives it a new date in the destination list, so it appears first
when sorted by Date Added (newest). Undo restores its previous date and position.
Open Library sync preserves the local date while the book remains on the same
shelf; a move made on Open Library uses its logged date when available.
Edition previews scale to the window height and expand while the list menu is open,
so all list options stay visible without scrolling. On roomy desktop windows,
edition previews use the same cover size and dialog width as Book details.
Each individual removal has its own Undo button and expires after six seconds,
independently of the other notification. Notifications include the book's subtitle
when available so books with the same title can be distinguished. Adding a removed book again dismisses
its outdated notification. Batch deletions use one notification to undo the
entire batch.
Press Ctrl+Z (Command+Z on Mac) to trigger the latest available Undo notification.
The same six-second expiry and two-notification limit apply. Typing in an input,
textarea or editable area keeps the browser's normal text undo; the shortcut does
not override text editing or add redo.

In Book details or an edition preview, click the cover (or focus it and press Enter)
to open the full-size cover viewer. Click the viewer or press Escape to return
to the details.

Search results use the same Book details and edition previews as My Lists.
Click a result's cover, title, or non-interactive area to view its details.
Browse editions opens the edition list; selecting an edition shows its details
and lets you add that specific edition to a list without changing the search result.

Search results are paged to fit the window: wide layouts with 7 or more books
per row show 2 rows per page, and narrower layouts show 3 rows (always at least
12 books). Resizing the window recalculates the page size and keeps the first
book you were viewing on screen.

Before you search, Search books shows trending books from Open Library, with
tabs for Today, This week and This month. It opens on Today and fills the same
number of rows as a search results page; Show more trending books adds more rows.
With "Hide books in my
lists" turned on, books you've already added are skipped and replaced by the
next trending ones.
Concurrent trending requests for the same period and readability mode share
in-flight work within a server instance. Readable and standard requests also
share the base trending lookup. The existing 30-minute memory caches remain;
successful responses may additionally be shared by the CDN for 60 seconds,
keyed by request URL, while browsers must revalidate. Errors and stale fallback
responses use `no-store`; failed in-flight requests are cleared so retries can
recover. These caches contain public discovery data only, not saved libraries.

Browse the stacks appears below Discover when the search box is empty. Its
keyboard-accessible, horizontally scrollable genre tiles are alphabetical:
Biography, Crime, Drama, Fantasy, Featured, History, Horror, Kids, Mystery,
Romance, Sci-Fi and Thriller. The decorative book illustrations need no image
requests. No stack is fetched until selected. Stacks use fixed Open Library
subject searches ordered by edition count; Featured explores popular fiction,
not Open Library's curated selections.

Stack cards use the existing details, edition browser and shelf controls.
Hide books in my lists filters loaded cards; Readable only reloads the stack
with Open Library's readable-edition search filter. Search sort/language controls
remain specific to search results. Show more loads the next 24 books, up to 100
pages, deduplicating loaded works. Failed pages keep displayed cards and offer
Try again. Switching stacks or starting a search cancels and discards older
requests. Clearing search restores the selected stack.

The public stack API validates category and page, shares in-flight requests,
caches successful pages in memory for five minutes (at most 100 pages total)
and permits 60 seconds of CDN caching. Errors are logged, returned explicitly,
and never cached. Trending and stacks share the edition-aware discovery mapping.

The discovery area also has a Recommended for you tab. It uses subjects and
languages from books in Read, Reading and Plan to Read to find related Open
Library works with editions in those languages, then hides books already in
your lists. Add more books to those lists to refresh and improve recommendations.

When syncing from Open Library, a logged edition without a cover is shown as the
work's newest edition that has one. Editions you pick in this app are kept as chosen.
If neither an edition cover nor a work cover is available, the logged edition's
Internet Archive image is used when it has an archive identifier. Sync uses the
work author names provided by the reading log, matching Open Library's work page;
edition authors are used when the work has no author names. Work author names come
from Open Library's reading-log data and may lag behind changes to its catalog.
Sync reads edition records in batches from Open Library's Books API rather than
its search index, so cover changes appear on the next successful sync even when
the index is out of date. Failed edition lookups fail the sync without replacing
your saved books.
Edition details are fetched in batches of up to 50 to reduce requests and waiting.
Every sync still refreshes all books, with the same request pacing and failure
checks; no saved metadata is used to hide a failed lookup. Shelf, edition-detail,
and sync cover-fallback reads allow 20 seconds per attempt and retry up to twice after a timeout, network failure
or temporary HTTP error. Retries use exponential backoff starting at 1.1 seconds and respect Retry-After
up to 30 seconds; longer delays fail the sync instead of retrying early.
Failed reads still stop the sync without replacing saved books, and exhausted
timeouts show a specific warning. Errors identify the shelf page, edition batch,
or cover-fallback work being read, both in the UI and server logs.
Invalid shelf pages also fail rather than being
treated as empty shelves. Login and shelf-write requests are not retried by this logic.
Click outside the Open Library connection dialog, press Escape, or choose Cancel
to close it without starting a sync.
Open Library connections use two-way sync only; log in to connect or sync.
Books previously imported by username stay saved, but no longer sync until you
log in. Already logged-in accounts keep their connected-account view.
On touch screens, the keyboard stays closed until you tap a login field.
The connection dialog separates sync benefits, account-switch guidance and login
instructions, with grouped fields and descriptive links for Internet Archive keys.
List cards are inserted and reordered in batches, without moving them when the
order is unchanged. Sync matching uses indexed candidates with the same edition,
work and fallback matching rules. Edition sorting computes publication dates once
per request without changing the order or featured picks.

To sync both ways, log in with your Open Library email and password in that
dialog. If you signed up for Open Library with Google, you have no password, so
choose "Signed up with Google?" and paste your Internet Archive access and secret
keys from https://archive.org/account/s3.php (sign in to archive.org with Google
first). The password or keys are sent only to Open Library to log in and are never stored.
The site keeps Open Library's login session in an HTTP-only cookie. While you're
logged in, adding, moving or deleting a book here also does it on Open Library, and
changes made on Open Library come here every 15 minutes or when you choose Sync now.
Routine startup syncs use saved books immediately and check for updates in the
background, without opening a dialog. The sidebar indicates sync progress.
Edits made during a reading-log request, including additions, removals, shelf
moves and ratings, take precedence over its results. Results from a disconnected
or changed account are discarded. Failed and incomplete syncs show a dismissible,
non-blocking warning and keep details in the account dialog; a successful sync
clears the warning. The existing 15-minute freshness interval is unchanged.
Explicit sign-in and Sync now open the connection dialog.
Sign-in and sync keep Back, Close, Cancel, Disconnect, Escape and
backdrop dismissal disabled until completion or failure, without a timed unlock.
Login and reading-log requests time out after three minutes and surface errors.
Routine periodic checks stay in the background. Successful syncs update lists
without reloading; the dialog shows "Up to date" and then closes after 1.2 seconds
for sign-in and manual syncs, or when opened during a background sync.
Errors and incomplete-sync warnings stay visible.
Right after logging in, and whenever you choose Sync now, books saved only in this
browser are added to Open Library unless Open Library already has that work. The sync
dialog shows how many books are waiting. Changes made while offline or logged out
wait and are sent once you're back online or log in again. Books without an Open
Library work, such as fallback search results, stay only in this app. Open Library
keeps one edition per book, so if you add another edition of a book that's already in
your lists, that extra edition stays only in this app and Open Library is left as it was.
Removing a synced book from Open Library removes it here on the next successful
sync, including copies previously marked as removed. Local-only books and extra
editions stay. Failed or malformed sync responses leave your books untouched;
incomplete shelves keep their existing books and show a warning.

## Cloud Library

### Website accounts (Clerk)

Website accounts are independent of Open Library. Guests keep their books in
this browser; signed-in users sync their library across PC and mobile using Neon.
Open Library is an optional, separate shelf integration.

For signed-in website users, **Import lists from Open Library** opens a separate
one-time import dialog. Enter an Open Library username to copy its public reading
log into the current website account; no password or Internet Archive keys are
required. This does not sign in to Open Library, link accounts, enable ongoing
sync, or send shelf changes back. Existing books and statuses are preserved,
including website copies of books subsequently removed from Open Library.
Importing is additive, not a mirror; shelf totals can therefore differ.
Repeated imports skip books already present. Imported copies are marked
local-only for Open Library and still sync through the website account.
Reading-log publication years and edition dates are normalized to text to match
cloud validation, including books without a logged edition or edition date.
Private reading logs cannot be imported this way. Successful imports close the
dialog automatically; partial imports keep it open with a warning.
While importing, back, close, Cancel, Escape and backdrop dismissal are blocked.
The username and submit button are disabled, repeated submissions are ignored,
and progress remains visible until completion or failure. All controls unlock
after the request finishes, including failures and timeouts.
Failed imports remain open with a red message and accent border. Missing or
inaccessible logs identify the requested username and explain that no books were
imported; they do not claim a private account is nonexistent. Retrying clears
the error styling while the new request runs.
The separate **Continue with Open Library** sign-in flow retains two-way sync;
pre-existing Open Library connections are not disconnected by an import.
The dialog keeps a brief one-time-copy summary and public-username guidance
visible; account separation and preservation details are collapsed under
"How importing works" to keep the form compact.

Create a Clerk application and enable Google, passwords, and email verification
codes in its authentication settings. In the Password tab, turn on
"Sign-up with password" and "Add password to account" so new email users choose
a password and existing users can add one under "Your account" → Security.
Email codes remain available as a fallback. Configure your production domain and Google's production
OAuth credentials in Clerk before deploying. Enable email codes for both sign-up
verification and sign-in, and disable email verification links in both places.
Users can read the code on another device and enter it in the browser where
they started signing in. Verification codes expire; never share them.

Set these environment variables locally in the ignored `.env` file and in the
appropriate Vercel environment **before building**, then restart/redeploy:

```text
PUBLIC_CLERK_PUBLISHABLE_KEY=<Clerk publishable key>
CLERK_SECRET_KEY=<Clerk secret key>
STORAGE_URL=<Neon Postgres connection string>
```

Only the publishable key may be public. Never put the secret key or database URL
in client code. Use Clerk development keys locally and production keys for the
production deployment. Without Clerk keys, guest mode and existing Open Library
connections remain available; the account dialog shows disabled sign-in buttons
and explains the required Clerk setup. Clerk configuration alone does not enable
sync: Neon must also be set.

The sidebar's account item (the last item on the mobile bottom bar) shows a grey
dot with "Sign in to sync" or a green dot with "Signed in as …". Signed out, it
opens a sign-in dialog with **Continue with Google**, **Continue with Open
Library**, and an email field. Email sign-in and sign-up stay inside the same
dialog (built with Clerk's custom-flow API): password, email codes, new-device
verification, "account not found" errors and account creation all appear in
place. Google sign-in returns through `/sso-callback`.
Signed in, the dialog offers Manage account, Open Library and sign out. Syncing
is automatic; the dialog shows device-only storage, queued changes, sync
progress, and successful cloud saves. First sign-in imports guest books without
overwriting existing cloud records or restoring deleted books. Signing out hides
account books and retains the per-account cache/outbox for the next sign-in.
It also disconnects Open Library on this device to prevent the next website
account from inheriting that integration. Disconnecting Open Library alone does
**not** sign out of the website or stop website cloud sync.

### Production Google consent screen

The public privacy policy is at `/privacy`, linked from the library page and
available without sign-in. Before publishing the Google OAuth app, deploy this
page and set the Google Auth Platform Branding homepage to
`https://www.myreadinglist.online` and privacy policy URL to
`https://www.myreadinglist.online/privacy`. Use `myreadinglist.online` as the
authorized domain. Then save Branding and publish from Audience.

Keep the policy's contact address and data practices accurate as the service
changes. Cloud data deletion requests currently require operator handling:
deleting a Clerk account alone does not delete its separate Neon library.

### Database configuration

Connect a Neon Postgres database to the Vercel project. The server reads
`STORAGE_URL`, `DATABASE_URL`, or `POSTGRES_URL`; these values must stay private
and must never use a `PUBLIC_` prefix. The required tables are created on the
first cloud access. Database access stays on the server.

For legacy Open Library-only cloud access, log in to Open Library again after
enabling the database. A successful login
creates a separate HTTP-only cloud session; existing username cookies cannot
authorize database access. No Open Library password or access keys are stored
in the database. Logging out revokes the current cloud session.

Cloud storage preserves each selected edition separately, including editions
that Open Library cannot put on its reading log. Existing browser books are
imported without replacing cloud records. Upload failures keep a persistent
per-account outbox, concurrent saves use revision checks, and deletion markers
prevent stale first-time imports from restoring removed books. Account switching
keeps a browser backup of the previous library. Cloud updates arrive on login,
returning to the page, reconnecting, and every minute while visible.

For localhost, privately set the database connection in the ignored `.env` file
and restart Astro, then sign in with the same website account (or the same Open
Library account for legacy access). Connecting the
database only to Vercel Production does not configure localhost or Preview.
Localhost and Production must use the same database to share their libraries;
Preview should use a separate database.

## Optional Search Fallback

Press Enter in the search field to search immediately or retry the unchanged
query, keeping its current filters and returning to the first page.

Multiword catalog searches first look for the full phrase in Open Library's
title index (including alternate edition titles). If there are no matches,
search widens to terms across title, subtitle and author, allowing a partial
final term. Both paths retain the selected sort, filters and server pagination;
phrase matches are not mixed with unrelated broad results.

Search uses Open Library first. When Open Library is unavailable it falls back to
Google Books (if `GOOGLE_BOOKS_API_KEY` is set), then to Internet Archive's cataloged
books. Readable-only searches skip Google Books: Internet Archive's lending library is
what "readable" means here. Internet Archive needs no key.

Google Books requires an API key: unauthenticated requests have a daily quota of zero.
Create one in the Google Cloud console (APIs & Services, enable "Books API", then
Credentials, API key; restrict it to the Books API) and set it privately:

```sh
GOOGLE_BOOKS_API_KEY=<key>
```

The free quota is about 1,000 requests a day per key, so Google Books results are cached
for a day in the shared cache (below). Pages larger than 40 results take two requests.
Google uses two-letter language codes; one selected language is sent to Google and any
others are filtered on the server.

Open Library search results are cached for 10 minutes. Before serving a cached
result, a live search-service check requests just one record's key, with a
five-second timeout. A failed check never serves the cached results. If
search fails, a warning is shown and results come only from a fallback provider
(saved Open Library matches are not mixed in). After a failure, that server instance
sends searches straight to the fallback for up to a minute, but lets one search try
Open Library every 15 seconds; a successful try ends the outage at once.

Each result shows the edition Open Library's index pairs with the work's cover
(`cover_edition_key`, else the first listed edition). Edition details for a page of
results are read with one Books API request (up to 50 editions) instead of one request
per book, and editions known to have no cover fall back to the work cover without
another lookup. Search no longer looks through every result's editions for the best
title match; Browse editions still lists them all on request. Language-filtered
searches still look up an edition in the chosen language for each result.

The language menu comes from a wider scan of up to 1,000 matching works. It runs
alongside the edition lookups and results wait for it at most 2.5 seconds; after that
the menu lists the languages of the results shown, and the scan finishes in the
background to fill the cache. A failed scan never turns a working search into an
outage.

A typical search makes three Open Library requests: the search, the language scan,
and the edition batch.

Fallback results link to their source and do not support the Open Library edition picker. Google Books and Internet Archive catalogs differ from Open Library, so fallback result totals may differ.

## Open Library requests and shared cache

Every Open Library request identifies the site with a User-Agent naming the app and a
contact, which Open Library rewards with three times the anonymous rate limit
(https://openlibrary.org/developers/api). Set `OPEN_LIBRARY_CONTACT` to an email
address; until then the public site URL is used.

When the Neon database is configured, server instances share public catalog
responses through a `catalog_cache` table: search responses (10 minutes, still
live-checked before use), edition details (6 hours), trending lists (30 minutes),
stack pages (1 hour) and Google Books results (1 day). The table is created on first
use and expired rows are cleared occasionally. The cache is best effort: database
reads and writes time out after 1.5 seconds and failures fall back to Open Library.
Values over 256 KB are not shared. Only public catalog data is stored, never a
reader's library, session or API keys.

## Page structure and motion

`src/pages/index.astro` and `src/components/BookSearch.astro` hold markup and their
scoped styles; their browser code lives in `src/scripts/library-page.ts` and
`src/scripts/book-search.ts`. The styles stay in the `.astro` files so Astro keeps
scoping them to their component.

`src/styles/motion.css` adds the decorative motion: skeleton cards while search,
trending and stacks load; result cards that rise in; covers that fade in once loaded
(`src/lib/cover-fade.ts`); a slight lift on hover; and fading dialogs and Undo
notifications. Everything is switched off when the device asks for reduced motion.

## Tests

Run `npm test` for the whole suite and `npm run check` for Astro/TypeScript
diagnostics. Individual files run with Node's built-in runner:

```sh
node --experimental-strip-types --test tests/cloud-library.test.ts tests/website-account.test.ts
```
