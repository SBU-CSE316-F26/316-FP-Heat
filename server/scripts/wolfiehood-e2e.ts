import express from 'express';
import pg from 'pg';
import { connectDatabase, withTransaction } from '../src/db';
import { hashPassword } from '../src/auth/passwords';
import { createWolfiehoodApp } from '../src/wolfiehood/app';
import { migrateWolfiehood } from '../src/wolfiehood/migrate';

const port = Number(process.env.WOLFIEHOOD_E2E_PORT);
const databasePort = Number(process.env.WOLFIEHOOD_E2E_DATABASE_PORT);
if (process.env.NODE_ENV !== 'test' || !port || !Number.isInteger(databasePort) || databasePort < 54000 || databasePort > 54999) {
    throw new Error('Playwright needs an explicit local test database port.');
}

const cluster = `postgres://postgres:postgres@127.0.0.1:${databasePort}`;
let initialized: Promise<void> | undefined;
async function initialize() {
    const admin = new pg.Client({ connectionString: cluster + '/postgres' });
    await admin.connect();
    try {
        await admin.query('CREATE DATABASE wolfiehood_test');
    } finally {
        await admin.end();
    }
    connectDatabase(cluster + '/wolfiehood_test');
    await migrateWolfiehood();
}

const server = express();
server.post('/test/reset', async (_req, res) => {
    initialized ??= initialize();
    await initialized;
    const fixturePassword = await hashPassword('market-analyst-456');
    await withTransaction(async client => {
        await client.query('TRUNCATE users, stocks, price_import_days RESTART IDENTITY CASCADE');
        // These invented candles are installed only in the isolated test database.
        await client.query(`INSERT INTO stocks (symbol,name,exchange,sector,type,is_sp500,is_dow30,is_nasdaq) VALUES
            ('AAPL','Apple','NASDAQ','Technology','STOCK',true,true,true),
            ('MSFT','Microsoft','NASDAQ','Technology','STOCK',true,true,true),
            ('QQQ','Nasdaq ETF','NASDAQ','Funds','ETF',false,false,true),
            ('NOP','No Price','NASDAQ','Technology','STOCK',false,false,true)`);
        await client.query(`INSERT INTO stocks (symbol,name,exchange,sector,type,is_nasdaq)
            SELECT 'T' || to_char(i, 'FM00'), 'Test Security ' || i, 'NASDAQ', 'Technology', 'STOCK', true
            FROM generate_series(1,26) i ORDER BY i`);
        await client.query(`INSERT INTO stock_prices (stock_id,trading_date,open,high,low,close,volume)
            SELECT id, d::date, px, px + 1, px - 1, px, id * 1000
            FROM stocks CROSS JOIN (VALUES ('2026-11-25'),('2026-11-27')) AS dates(d)
            CROSS JOIN LATERAL (SELECT CASE symbol WHEN 'AAPL' THEN 100 + (d = '2026-11-27')::int * 10
              WHEN 'MSFT' THEN 200 - (d = '2026-11-27')::int * 10 ELSE id * 10 END AS px) v
            WHERE symbol <> 'NOP'`);
        await client.query(`INSERT INTO stock_fundamentals (stock_id, fiscal_end, revenue, net_income, eps, assets, liabilities, equity, shares_outstanding)
            SELECT id, '2025-12-31', 10000, 1000, 5, 20000, 7000, 13000, 1000 FROM stocks WHERE symbol='AAPL'`);
        await client.query('INSERT INTO users (email,username,password_hash) VALUES ($1,$2,$3)',
            ['analyst@example.test', 'Market Analyst', fixturePassword]);
        await client.query(`INSERT INTO lists (owner_id, description, published_at) VALUES
            (1,'Public technology picks','2026-11-28T14:00:00Z'), (1,'Private investment notes',NULL)`);
        await client.query(`INSERT INTO list_items (list_id,stock_id,rating,target_price,position)
            SELECT 1,id,'BUY',120,0 FROM stocks WHERE symbol='AAPL'`);
    });
    res.sendStatus(204);
});
server.get('/test/ready', (_req, res) => res.sendStatus(204));
server.use(createWolfiehoodApp());
server.listen(port, '127.0.0.1');
