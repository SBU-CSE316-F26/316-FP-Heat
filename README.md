# Wolfiehood

Wolfiehood is a CSE 316 stock research and simulated trading application. It
uses React and TypeScript on the client, Express on Node.js, and PostgreSQL.

The [Part 1 design](docs/design.pdf) and [OpenAPI contract](docs/openapi.yaml)
are the feature references. The current app supports guest navigation,
registration, login, logout and account settings.

## Local development

You need Node.js 22.22 or a later 22.x release, or Node.js 24 or newer, plus
npm and PostgreSQL 16 or later with a login that can connect to a local
database. Install Chrome to run the browser tests.

1. Run `npm ci` from the repository root. A first install usually takes a minute
   or two, depending on the connection.
2. Create a database named `wolfiehood` in PostgreSQL. For example, run
   `createdb -U postgres wolfiehood` with a PostgreSQL user allowed to create
   databases.
3. Copy `server/.env.example` to `server/.env` if it doesn't exist. Set
   `WOLFIEHOOD_DATABASE_URL` to your new database with the correct credentials.
   Generate `JWT_SECRET` with `openssl rand -hex 32` and put it in the same file.
4. Run `npm run dev` and open <http://localhost:9000>. Vite serves the page and
   proxies API calls to Express on port 4000. Open
   <http://localhost:9000/api/health> to check the PostgreSQL connection.
   A 204 response means the connection works. The setup needs no market-data key.

To preview a built client, run `npm run build` followed by `npm start`.

## Verification

Run `npm run typecheck`, `npm test`, and `npm run test:e2e` from the repository
root. The browser suite uses installed Chrome and includes a Wolfiehood
navigation project. Run `npm run test:e2e -- --project=wolfiehood` to select
that project. The inherited HW4 suites start their own temporary PostgreSQL
instances.
If its PostgreSQL port 54100 is in use, run
`E2E_DATABASE_PORT=54103 npm run test:e2e` with a free port.

The [HW4 starter guide](docs/hw4-starter.md) records the inherited code and
tests. Its `seed` and `migrate` commands target the HW4 database.

## Market data

1. Run `npm run data:universe -- /path/to/constituents.json`. Use current
   S&P 500 and Dow 30 constituent snapshots with arrays named `sp500`
   and `dow30`. Each entry has `symbol` and `name`, with optional
   `exchange`, `sector` and `type` (`STOCK` or `ETF`). An optional
   `metadata` array can supply sectors for other Nasdaq symbols. The script
   merges these snapshots with the [Nasdaq Trader symbol directory](https://nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs).
   Pass a second path to use a saved Nasdaq file. Expect under a minute.
2. Get a Massive API key with access to U.S. equities grouped daily bars
   and set `MASSIVE_API_KEY` in `server/.env`. Run `npm run data:prices`
   to import a year of completed daily closes, or pass inclusive dates
   such as `npm run data:prices -- 2026-11-25 2026-11-27`.
   Allow about 80 minutes for a full year at 12.5 seconds per request,
   plus API response times and any retries. Re-running resumes from
   committed dates. [Massive Daily Market Summary](https://massive.com/docs/rest/stocks/aggregates/daily-market-summary)
3. Set `SEC_USER_AGENT` to a descriptive name and email address (for example,
   `Wolfiehood Markets analyst@example.com`) in `server/.env`, then run
   `npm run data:fundamentals`. A single-symbol refresh takes seconds
   (`npm run data:fundamentals -- AAPL`). A full run typically takes 15–45
   minutes depending on the number of issuers and SEC response times.
   No SEC API key is required. [SEC EDGAR data APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)
