# Wolfiehood

Wolfiehood is a CSE 316 stock research and simulated trading application. It uses React and TypeScript on the client, Express on Node.js, and PostgreSQL.

The [Final design](docs/design.pdf) and [OpenAPI contract](docs/openapi.yaml) describe the implementation. Guests can browse the market, public recommendations, comments, trending stocks and investors. Registered users can trade with simulated cash, draft and publish lists, and join discussions.

## Local development

You need Node.js 22.22 or a later 22.x release, or Node.js 24 or newer, plus npm and PostgreSQL 16 or later with a login that can connect to a local database. Install Chrome to run the browser tests.

1. Run `npm ci` from the repository root. A first install usually takes a minute or two, depending on the connection.
2. Create a database named `wolfiehood` in PostgreSQL. For example, run `createdb -U postgres wolfiehood` with a PostgreSQL user allowed to create databases.
3. Copy `server/.env.example` to `server/.env` if it doesn't exist. Set `WOLFIEHOOD_DATABASE_URL` to your new database with the correct credentials. Generate `JWT_SECRET` with `openssl rand -hex 32` and put it in the same file.
4. Run `npm run dev` and open <http://localhost:9000>. Vite serves the page and proxies API calls to Express on port 4000. Open <http://localhost:9000/api/health> to check the PostgreSQL connection. A 204 response means the connection works. The setup needs no market-data key.

To preview a built client, run `npm run build` followed by `npm start`.

## Verification

Run `npm run typecheck`, `npm test`, and `npm run test:e2e` from the repository root. The browser suite uses installed Chrome and includes a Wolfiehood navigation project. Run `npm run test:e2e -- --project=wolfiehood` to select that project. The inherited HW4 suites start their own temporary PostgreSQL instances. Before every Wolfiehood scenario, the reset endpoint calls the same `generateSample` transaction, cleanup and row writer used by `data:reset`. A test-only small profile provides one known analyst and two lists; the CLI always generates the full profile. Synthetic market fixtures are installed once and survive user-data resets. Browser requests to external origins are blocked. If its PostgreSQL port 54100 is in use, run `E2E_DATABASE_PORT=54103 npm run test:e2e` with a free port.

The [HW4 starter guide](docs/hw4-starter.md) records the inherited code and tests. Its `seed` and `migrate` commands target the HW4 database.

## Market data

1. Run `npm run data:universe`. The command downloads the maintained [S&P 500 constituent CSV](https://github.com/datasets/s-and-p-500-companies/blob/main/data/constituents.csv) and both [Nasdaq Trader directories](https://nasdaqtrader.com/Trader.aspx?id=SymbolDirDefs), including `nasdaqlisted.txt` and `otherlisted.txt`, then merges the Dow 30 membership snapshot in `server/src/wolfiehood/data/universeSources.ts`. Expect under a minute. Downloads and parsing finish before any database changes. An incomplete S&P table causes the import to fail. For saved input, pass a constituent CSV or JSON path, followed by optional Nasdaq and other-listed directory paths. For example: `npm run data:universe -- /path/sp500_constituents.csv /path/nasdaqlisted.txt /path/otherlisted.txt`. The JSON has `sp500` and `dow30` arrays with `symbol`, `name` and optional `sector`, `exchange`, `type` fields. `WOLFIEHOOD_INDEX_FILE` can also select that JSON.
2. Get a Massive API key with access to U.S. equities grouped daily bars and set `MASSIVE_API_KEY` in `server/.env`. Run `npm run data:prices` to import a year of completed daily closes, or pass inclusive dates such as `npm run data:prices -- 2026-11-25 2026-11-27`. Allow about 80 minutes for a full year at 12.5 seconds per request, plus API response times and any retries. Re-running resumes from committed dates. [Massive Daily Market Summary](https://massive.com/docs/rest/stocks/aggregates/daily-market-summary)
3. Set `SEC_USER_AGENT` to a descriptive name and email address (for example, `Wolfiehood Markets analyst@example.com`) in `server/.env`, then run `npm run data:fundamentals`. For a single-symbol refresh, run `npm run data:fundamentals -- AAPL`. The importer requests annual duration frames and four quarter-end instant frames per year, across the current calendar year and the two preceding years. This includes already-reported non-calendar fiscal years; future period ends are excluded. Requests are shared across issuers and alternate revenue/EPS concepts fill missing values. The importer checks SEC submissions once per CIK. It reads company facts when the filings identify a newer annual period or when there is no annual USD frame. If Company Facts lacks the latest period, it checks the XBRL instance attached to the filing. Full import time depends on the number of issuers, SEC response times, and retries. The summary lists skipped symbols and filing periods that could not be imported. To check filings directly for specific securities, run `npm run data:fundamentals -- AAPG,ACB,ADSE 2026-11-23 --filings-only`. This mode skips shared frames, checks the latest annual period for each issuer through the cutoff and only writes a report for that period. To limit reporting periods and exception filing dates, use `npm run data:fundamentals -- all 2026-11-23`. Frames themselves do not reconstruct historical filing availability; use archived responses when an exact historical snapshot is required. Original currencies are retained; the stock page labels them and omits P/E when report currency is not USD. No SEC API key is required. [SEC EDGAR data APIs](https://www.sec.gov/search-filings/edgar-application-programming-interfaces)

4. Run `npm run data:sample -- wolfiehood-2026 2026-12-04T00:00:00Z` against a database with prices and no users. Use a current timestamp for recent sample activity. The command creates 500 members, 2,000 lists, 20,000 comments, 50,000 fills and 10,000 likes. Each trade uses an existing imported close. Expect roughly 30–90 seconds with the default bcrypt cost, depending on the machine.
5. Run `npm run data:reset -- wolfiehood-2026 2026-12-04T00:00:00Z` to **erase all user activity in the configured Wolfiehood database** and recreate the samples. It preserves securities, prices, fundamentals and import checkpoints. Expect a similar runtime to generation.

The same seed, anchor timestamp, imported snapshot and application version reproduce the logical rows. Password hashes have independent bcrypt salts. Without an explicit anchor, the generator uses the current time. If the sample commands report that a complete ledger is impossible, import a broader price snapshot with affordable securities.

| Sample login | Password |
| --- | --- |
| joe@shmo.com | `12345678` |
| jane@doe.com | `abcdefgh` |
| sample-investor-3@example.test | `wolfiehood-demo-123` |

Open **Markets** to inspect imported closes or **Portfolio** to trade after logging in. The app uses the last imported close for each fill and never contacts a data provider during an app request. Setting a nondefault Express port also requires setting Vite’s `API_URL` to that port.
