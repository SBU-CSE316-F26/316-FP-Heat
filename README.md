# Wolfiehood

Wolfiehood is a CSE 316 stock research and simulated trading application. It
uses React and TypeScript on the client, Express on Node.js, and PostgreSQL.

The [Part 1 design](docs/design.pdf) and [OpenAPI contract](docs/openapi.yaml)
are the feature references. The current app has a welcome page, guest
navigation, and routes for the screens in the design. Account forms and
market data will be added in their respective implementation phases.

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
