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
| 2.10 | `stock.spec.ts` checks symbol lookup, each quote and research statistic, all seven returns, annual fundamentals, rating counts and average target, and missing data. `investors.spec.ts` verifies all published stock ratings count while Trending retains only the latest per author. |
| 2.11–2.13 | `portfolio.spec.ts` checks buy/sell, portfolio refresh, persisted history and reset confirmation. `wolfiehoodTrading.test.ts` checks weighted cost, invalid orders and concurrent orders at the cash boundary. |
| 2.14–2.18 | `editor.spec.ts` and `lists.spec.ts` check draft creation, edit history, publication, adding from stock research, copy, delete and ownership. |
| 2.19–2.21 | `lists.spec.ts` checks guest and owner search results and the exact order across pages for date, likes, comments, owner and stock count in both directions. `comments.spec.ts` verifies list likes. |
| 2.22 | `investors.spec.ts` checks the latest published opinion per investor and deletion fallback. `wolfiehoodSample.test.ts` checks the 25-stock limit and request latency on a full sample. |
| 2.23–2.27 | `comments.spec.ts` checks both subjects, plaintext, validation, one reply level, author-only edit/delete and idempotent likes. |
| 2.28–2.31 | `investors.spec.ts` checks the exact order across pages for all six leaderboard sorts, including equal returns and private portfolios. It also checks search and profile access. `account.spec.ts` checks changes to sharing preferences. |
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
not a full real-fundamentals import. See the December 5 acceptance results for
the subsequent full-scale checks.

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

## Reporting currency and short annual periods

Migration 007 adds reporting currency, exact period start, filing date, accounting
standard and accession to fundamentals. Shared USD frames remain the bulk path.
Missing-frame issuers use annual submissions plus company facts, deduplicated by
CIK. The parser matches report end and accession, chooses the longest applicable
period for each currency and never substitutes a standalone quarterly filing.
It supports US-GAAP and IFRS without silently converting currencies. Stock detail
preserves the currency and hides cross-currency P/E.

`annualReports.test.ts`, the market integration suite, and the stock browser suite
cover currency consistency, short first years, annual/quarterly separation,
late-filing exclusion and the rendered currency label.

## Local market and demo acceptance (December 5, 2026)

The configured local `wolfiehood` database holds **1,297,482 real daily bars**
for 5,957 symbols across 261 trading dates from **2025-11-10 through 2026-11-23**
(378 elapsed days). The OHLCV integrity check found zero invalid rows. In an
isolated database, replaying the supplied real price snapshot through the current
importer loaded 1,275,647 bars through 2026-11-13. The interrupted import resumed
from its checkpoint, a complete rerun added zero rows, and ten stored OHLCV
samples matched the source. The universe replay loaded 5,940 active securities,
503 S&P 500 constituent securities and 30 Dow constituents, with no missing
exchanges. A live Massive request for the supplied snapshot's final session
returned HTTP 200. The full-year import was verified by backup replay.

### Annual fundamentals

The local database has a report for **4,193 of 4,662 active stocks (89.9%)**,
including 500 of 503 S&P 500 constituent securities and all 30 Dow constituents.
The three uncovered S&P 500 symbols are HONA, VYLR and XOM. For XOM,
the SEC ticker mapping points to the new ExxonMobil Holdings CIK. Its
predecessor CIK holds the fiscal 2025 10-K. The targeted December 7 refresh
then imported XOM's December 31, 2025 fiscal year from that predecessor, SEC
accession `0000034088-26-000045`. The importer considers predecessor fiscal
periods ending before the reorganization and prefers a newer annual report
from the successor when available.
The latest stored rows include 593 fiscal periods ending in 2026, 210 short
annual periods, and 120 rows denominated in currencies other than USD. The
standalone replay of saved SEC responses imported 4,189 active symbols and
produced identical results on repeat. The difference between the two counts
comes from separate runs against the existing local database and a clean
replay database.

For the 2026-11-23 cutoff, an EDGAR submissions comparison found matching
report ends for 357 of 502 covered symbols with available filings, including
AAPL, MSFT, NVDA, WMT, ABVX and AFYA. This sample includes issuers already
investigated for missing annual frames, so the match rate applies to this
sample. The comparison flagged 145 later report dates for review. See the
XBRL backfill below for their verified disposition. Frames lack the filing
date needed to establish historical availability for every reported value.

### Complete sample and Trending

`npm run data:sample -- wolfiehood-2026 2026-12-04T00:00:00Z` populated the
previously empty local user tables with 500 members, 2,000 lists, 20,000
comments, 50,000 trades and 10,000 likes. All 50,000 fills matched the imported
close for their symbol and date. Joe and Jane each logged in through Chrome
and opened Portfolio with 100 trades each. Chrome also rendered all 25
Trending results. Across 20 sequential local HTTP requests to
`/api/trending`, median latency was 9 ms, p95 was 19 ms and the maximum was
31 ms, below the one-second requirement on this full dataset. Real price rows,
provider responses and credentials remain local.

## Current working tree tests (December 5, 2026)

`E2E_DATABASE_PORT=54119 npm run test:all` passed typechecking, all 169 server
tests, all 313 client tests and all 186 Playwright scenarios, including 35
Wolfiehood scenarios. The first run exposed an SEC integration fixture whose
2025 report was outside its configured one-year window. The test now covers
both 2025 and 2026. The rerun also passed the duplicate-key regression and
the new cross-page sorting and stock-statistics assertions.

## EDGAR archive backfill (December 5, 2026)

The filing-only refresh used the **2026-11-23** cutoff and reviewed **145
securities across 122 SEC issuers**. It updated **140 securities** to their
latest annual report. The other five already held their latest annual
report for **2025-12-31**. CSHR and CSHRW, HQ and HQWWW, and XNDU had been
flagged because their newer Forms 20-F reported a shell-company event date.
The original filing covers confirmed the shell-company designation and the
corresponding 2025 filings confirmed the annual-report designation. After
the refresh, all **145** stored periods matched their latest eligible
annual reports through the cutoff.

The live pilot matched the exact period end, currency and SEC accession
for AAPG (2025-12-31, CNY), ACB (2026-03-31, CAD) and ADSE
(2025-12-31, EUR). The AAPG total assets of CNY 3,963,577,000 were
derived from current and noncurrent assets and confirmed against
liabilities plus equity in the same statement.

Of the 140 updated securities, 84 have all six research-page fields.
A security can contribute to more than one missing-field count.

| Field | Missing among the 140 updated | Missing among all 145 |
| --- | ---: | ---: |
| Revenue | 20 | 25 |
| Net income | 7 | 7 |
| EPS | 17 | 17 |
| Total assets | 4 | 4 |
| Liabilities | 24 | 24 |
| Equity | 0 | 0 |
| Shares outstanding | 29 | 29 |

The machine-readable and CSV records are stored locally under
`output/market-data/annual-backfill/`. They include the prior, screened and
verified periods, SEC accession, currency, status, values and missing fields
for each security. The service keeps unavailable fields null. The browser
suite passed all 186 scenarios during the backfill, and the final service
suite passed all 173 tests after the filing classification change.
