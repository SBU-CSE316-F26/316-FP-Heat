# Wolfiehood verification

Run the suites through the repository-root scripts in the README. Wolfiehood
browser tests reset a separate PostgreSQL database before each scenario. The
test fixtures use invented closing prices and never contact market providers.
The browser reset endpoint and `data:reset` call the same `generateSample`
transaction and row writer. The browser-only small profile is unavailable outside
`NODE_ENV=test`; normal data commands always create the full dataset. Market
fixtures are installed once, then retained through every user-data reset.

| SRS | Checks |
| --- | --- |
| 2.1–2.4 | `account.spec.ts` drives registration, account updates, credential checks, password change, logout, protected-route recovery, inline field errors and invalid-form submission prevention. |
| 2.5–2.6 | `navigation.spec.ts` exercises guest entry, persistent navigation, deep links, history, account menu and missing routes. `comments.spec.ts` and `lists.spec.ts` also check guest permissions. |
| 2.7–2.9 | `markets.spec.ts` checks closing dates, movers, combined filters, clear, all sort directions, nullable quotes and paging. `wolfiehoodMarket.test.ts` checks missing prices, imports and API filtering. |
| 2.10 | `stock.spec.ts` checks real route lookup, quote display, research data, missing values and the published-recommendation link. `investors.spec.ts` verifies all published stock ratings count while Trending retains only the latest per author. |
| 2.11–2.13 | `portfolio.spec.ts` checks buy/sell, portfolio refresh, persisted history and reset confirmation. `wolfiehoodTrading.test.ts` checks weighted cost, invalid orders and concurrent orders at the cash boundary. |
| 2.14–2.18 | `editor.spec.ts` and `lists.spec.ts` check draft creation, edit history, publication, adding from stock research, copy, delete and ownership. |
| 2.19–2.21 | `lists.spec.ts` checks guest and owner search results, count-based sorting and pagination. `comments.spec.ts` verifies list likes. |
| 2.22 | `investors.spec.ts` checks the latest published opinion per investor and deletion fallback. `wolfiehoodSample.test.ts` checks the 25-stock limit and request latency on a full sample. |
| 2.23–2.27 | `comments.spec.ts` checks both subjects, plaintext, validation, one reply level, author-only edit/delete and idempotent likes. |
| 2.28–2.31 | `investors.spec.ts` and `account.spec.ts` check search, leaderboard, profile details, privacy on the wire and changing sharing preferences. |
| 2.32–2.34 | `wolfiehoodMarket.test.ts` exercises automatic S&P/Nasdaq downloads, incomplete-input safety, index merging, price retries and resumability, and SEC batch-frame annual selection with concept fallbacks, current-year annual reports, early-year fiscal ends and exact instant-date matching using offline responses. |
| 2.35–2.36 | `wolfiehoodSample.test.ts` checks dataset size, sample credentials, deterministic regeneration, shared full/browser reset persistence, empty-table identities, market preservation and replay of every trade. `reset.spec.ts` checks removal of sessions, accounts, trades, comments and likes while market research stays unchanged. |
| 2.37 | Trading and sample integration tests verify imported closing prices, integer shares, cash and position limits, cost basis and balance reconciliation. |

Live provider imports depend on credentials and current index snapshots.
The offline fixtures exercise the import behavior without those services.

## Follow-up verification (commits 17-21)

Each change in commits 17-21 passed `npm run typecheck` and `npm test`.
The combined verification run passed 165 server tests, 313 client tests and
all 182 Playwright scenarios (including 31 Wolfiehood scenarios) with
`E2E_DATABASE_PORT=54105`.

The supplied 2026-11-13 universe snapshot was imported into a temporary database:
5,940 securities, 503 S&P members, 30 Dow members and zero missing exchanges.
Both symbol directories and both supported S&P CSV header formats are covered.
An actual SEC CY2026 Revenues frame request succeeded and returned 183 issuers,
including non-calendar fiscal ends in 2026. This checks live endpoint availability,
not a full real-fundamentals import. The bulk provider price/fundamentals imports
remain unverified; offline fixtures validate retry, resume and parsing behavior.

The received price backup ends on 2026-11-13, the agreed snapshot cutoff; no
December refresh is required for that snapshot. Its fundamentals CSV has fiscal
year labels but no exact period-end dates, so those dates must not be invented.
Provider prices and credentials remain outside the repository.

The independent duplicate-key issue in the list detail/editor is tracked separately
from these five commits; see the commit 22 verification below.

## Independent duplicate-key fix (commit 22)

`ListPage` rendered `CommentsSection` and `ListEditor` as siblings with the same
numeric list ID as their key. Keys now include the component role as well as the
list ID, preserving remounts on list changes without sibling collisions.
The new editor regression failed on the original code with captured duplicate-key
console errors, then passed after the fix. It exercises save/reopen and switching
between two drafts, checks saved field state, and fails on any duplicate-key warning.
The fixed run passed all 32 Wolfiehood browser scenarios with no duplicate-key
warnings, plus typechecking, 165 server tests and 313 client tests.
