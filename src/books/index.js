// The books (#84): each venue you trade or hold money in, with what it is and where it sits. Each book is a folder
// here; a new venue is a new folder that gets the same page. Plain facts only (no imports), so lib/accounts.js can read
// them: which accounts go out of every view while a book is switched off, and which sit under More.
import kite from "./kite/index.js";
import invest from "./invest/index.js";
import offline from "./offline/index.js";
import prop from "./prop/index.js";
import exness from "./exness/index.js";

// In the order the new layout lists them (#84 section 1): Invest, Kite, Prop; Offline under More; Exness off
export const BOOKS = [invest, kite, prop, offline, exness];
export const bookById = (id) => BOOKS.find(b => b.id === id) || null;
/** The books an edition has: your app ("owner") or NSF² Learn ("student") */
export const booksFor = (edition) => BOOKS.filter(b => b.editions.includes(edition));
/** The account ids a book names outright (a prop book's are every prop account, so none here) */
export const accountIdsOf = (book) => Array.isArray(book?.accounts) ? book.accounts : [];
/** Account ids kept under More, not on their world's chips */
export const MORE_ACCOUNT_IDS = BOOKS.filter(b => b.place === "more").flatMap(accountIdsOf);
/** Books with an on/off switch: [{ book, account }] — the book is off while that account is archived */
export const SWITCHED = BOOKS.filter(b => b.switch).map(b => ({ book: b, account: b.switch }));
