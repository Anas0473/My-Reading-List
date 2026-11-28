// Open Library allows identified clients (app name plus a contact) three times the request rate
// of anonymous ones: https://openlibrary.org/developers/api. Set OPEN_LIBRARY_CONTACT to an email
// address in the deployment environment; the public site URL is used until then.
const contact = (typeof process !== 'undefined' && process.env?.OPEN_LIBRARY_CONTACT?.trim())
  || 'https://www.myreadinglist.online';

export const OPEN_LIBRARY_USER_AGENT = `MyReadingList/1.0 (${contact})`;

export const openLibraryHeaders = { 'User-Agent': OPEN_LIBRARY_USER_AGENT } as const;
