# Wolfiehood verification

Run the suites through the repository-root scripts in the README. Wolfiehood
browser tests reset a separate PostgreSQL database before each scenario. The
test fixtures use invented closing prices and never contact market providers.

| SRS | Checks |
| --- | --- |
| 2.1–2.4 | `account.spec.ts` drives registration, account updates, credential checks, password change, logout, and protected-route recovery. |
| 2.5–2.6 | `navigation.spec.ts` exercises guest entry, persistent navigation, deep links, history, account menu and missing routes. `comments.spec.ts` and `lists.spec.ts` also check guest permissions. |
| 2.7–2.9 | `markets.spec.ts` checks closing dates, movers, combined filters, clear, all sort directions, nullable quotes and paging. `wolfiehoodMarket.test.ts` checks missing prices, imports and API filtering. |
| 2.10 | `stock.spec.ts` checks real route lookup, quote display, research data, missing values and the published-recommendation link. |
| 2.11–2.13 | `portfolio.spec.ts` checks buy/sell, portfolio refresh, persisted history and reset confirmation. `wolfiehoodTrading.test.ts` checks weighted cost, invalid orders and concurrent orders at the cash boundary. |
| 2.14–2.18 | `editor.spec.ts` and `lists.spec.ts` check draft creation, edit history, publication, adding from stock research, copy, delete and ownership. |
| 2.19–2.21 | `lists.spec.ts` checks guest and owner search results, count-based sorting and pagination. `comments.spec.ts` verifies list likes. |
| 2.22 | `investors.spec.ts` checks the latest published opinion per investor and deletion fallback. `wolfiehoodSample.test.ts` checks the 25-stock limit and request latency on a full sample. |
| 2.23–2.27 | `comments.spec.ts` checks both subjects, plaintext, validation, one reply level, author-only edit/delete and idempotent likes. |
| 2.28–2.31 | `investors.spec.ts` and `account.spec.ts` check search, leaderboard, profile details, privacy on the wire and changing sharing preferences. |
| 2.32–2.34 | `wolfiehoodMarket.test.ts` exercises Nasdaq/index merging, price retries and resumability, and SEC annual fact selection using offline responses. |
| 2.35–2.36 | `wolfiehoodSample.test.ts` checks dataset size, sample credentials, deterministic regeneration, reset isolation and replay of every trade. |
| 2.37 | Trading and sample integration tests verify imported closing prices, integer shares, cash and position limits, cost basis and balance reconciliation. |

Live provider imports depend on credentials and current index snapshots.
The offline fixtures exercise the import behavior without those services.
