import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { query } from '../../src/db';
import { createWolfiehoodApp } from '../../src/wolfiehood/app';
import { generateSample, sampleSize } from '../../src/wolfiehood/data/sampleData';
import { migrateWolfiehood } from '../../src/wolfiehood/migrate';
import { startDatabaseWithMigrations, stopDatabase } from '../helpers/database';

beforeAll(async () => { await startDatabaseWithMigrations(migrateWolfiehood); });
afterAll(stopDatabase);

const countData = `SELECT (SELECT count(*)::int FROM users) AS users,
    (SELECT count(*)::int FROM lists) AS lists,
    (SELECT count(*)::int FROM comments) AS comments,
    (SELECT count(*)::int FROM trades) AS trades,
    (SELECT count(*)::int FROM list_likes) + (SELECT count(*)::int FROM comment_likes) AS likes`;

async function digest() {
    const [row] = await query<{ sample: string; market: string }>(
        `SELECT md5(concat_ws('|',
            (SELECT jsonb_agg(to_jsonb(u) - 'password_hash' ORDER BY u.id) FROM users u),
            (SELECT jsonb_agg(to_jsonb(l) ORDER BY l.id) FROM lists l),
            (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM list_items i),
            (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM trades t),
            (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.user_id,p.stock_id) FROM positions p),
            (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM comments c),
            (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.list_id,k.user_id) FROM list_likes k),
            (SELECT jsonb_agg(to_jsonb(k) ORDER BY k.comment_id,k.user_id) FROM comment_likes k))) AS sample,
            md5(concat_ws('|',
                (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM stocks s),
                (SELECT jsonb_agg(to_jsonb(p) ORDER BY p.stock_id,p.trading_date) FROM stock_prices p),
                (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.stock_id,f.fiscal_end) FROM stock_fundamentals f),
                (SELECT jsonb_agg(to_jsonb(d) ORDER BY d.trading_date) FROM price_import_days d))) AS market`
    );
    return row;
}

it('replays full sample ledgers, keeps market data intact and reproduces rows with the same seed', async () => {
    const anchor = new Date('2026-12-04T00:00:00.000Z');
    await expect(generateSample({ seed: 'repeatable', anchor })).rejects.toThrow('Import market prices');
    await query(`INSERT INTO stocks(symbol,name,type) SELECT 'TEST' || i, 'Fixture ' || i, 'STOCK'
                  FROM generate_series(1,30) i ORDER BY i`);
    await query(`INSERT INTO stock_prices(stock_id,trading_date,open,high,low,close,volume)
        SELECT s.id,d.day,px,px,px,px,10000 FROM stocks s
        CROSS JOIN generate_series('2026-11-09'::date,'2026-11-13'::date,'1 day'::interval) d(day)
        CROSS JOIN LATERAL (SELECT 10 + s.id + extract(day from d.day)::int * (s.id % 3 - 1) AS px) prices
        WHERE px > 0`);
    await query("INSERT INTO stock_fundamentals(stock_id,fiscal_end,revenue) VALUES (1,'2025-12-31',999)");

    const originalMarket = (await digest()).market;
    const options = { seed: 'repeatable', anchor };
    expect(await generateSample(options)).toMatchObject(sampleSize);
    expect((await query(countData))[0]).toEqual(sampleSize);
    await expect(generateSample(options)).rejects.toThrow('empty users table');
    const first = await digest();

    const [ledger] = await query<{ invalid: number }>(`WITH running AS (
        SELECT t.*,
            100000 + sum(CASE WHEN side='BUY' THEN -shares*fill_price ELSE shares*fill_price END)
                OVER (PARTITION BY user_id ORDER BY executed_at,id) AS cash,
            sum(CASE WHEN side='BUY' THEN shares ELSE -shares END)
                OVER (PARTITION BY user_id,stock_id ORDER BY executed_at,id) AS owned
        FROM trades t
    )
    SELECT count(*)::int AS invalid FROM running r
    LEFT JOIN stock_prices p ON p.stock_id=r.stock_id AND p.trading_date=r.close_date
    WHERE r.cash<0 OR r.owned<0 OR p.close IS DISTINCT FROM r.fill_price`);
    expect(ledger.invalid).toBe(0);
    const [settled] = await query<{ mismatches: number }>(`WITH balance AS (
        SELECT user_id, 100000 + sum(CASE WHEN side='BUY' THEN -shares*fill_price ELSE shares*fill_price END) AS cash
        FROM trades GROUP BY user_id
    ), amounts AS (
        SELECT user_id,stock_id,sum(CASE WHEN side='BUY' THEN shares ELSE -shares END) AS shares FROM trades GROUP BY user_id,stock_id
    ), expected_positions AS (
        SELECT * FROM amounts WHERE shares > 0
    )
    SELECT (SELECT count(*)::int FROM users u JOIN balance b ON b.user_id=u.id WHERE u.cash<>b.cash)
           + (SELECT count(*)::int FROM expected_positions e FULL JOIN positions p USING (user_id,stock_id)
              WHERE e.shares IS DISTINCT FROM p.shares) AS mismatches`);
    expect(settled.mismatches).toBe(0);

    const api = request(createWolfiehoodApp());
    for (const [email,password] of [['joe@shmo.com','12345678'], ['jane@doe.com','abcdefgh']]) {
        const login = await api.post('/api/auth/login').send({ email, password });
        expect(login.status).toBe(200);
    }
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
        const start = performance.now();
        const trending = await api.get('/api/trending');
        times.push(performance.now() - start);
        expect(trending.status).toBe(200);
        expect(trending.body.items).toHaveLength(25);
    }
    console.log('Full-sample trending (ms):', times.map(time => Math.round(time)));
    expect(Math.max(...times)).toBeLessThan(1000);

    expect(await generateSample({ ...options, reset: true })).toMatchObject(sampleSize);
    const second = await digest();
    expect(first.market).toBe(originalMarket);
    expect(second).toEqual(first);
    expect(await generateSample({ ...options, seed: 'different', reset: true })).toMatchObject(sampleSize);
    const third = await digest();
    expect(third.market).toBe(originalMarket);
    expect(third.sample).not.toBe(first.sample);
}, 120000);

it('uses the same reset writer for browser fixtures and preserves all imported market data', async () => {
    const anchor = new Date('2026-12-04T00:00:00Z');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ('AAPL','Apple','STOCK')");
    await query(`INSERT INTO stock_prices(stock_id,trading_date,open,high,low,close,volume)
        SELECT id,'2026-11-27',110,111,109,110,10000 FROM stocks WHERE symbol='AAPL'`);
    await query("INSERT INTO price_import_days VALUES ('2026-11-27',1)");
    const before = (await digest()).market;
    const options = { seed: 'wolfiehood-browser', anchor, reset: true, profile: 'browser' as const };
    const expected = { users: 1, lists: 2, comments: 0, trades: 0, likes: 0 };
    expect(await generateSample(options)).toMatchObject(expected);
    expect((await query(countData))[0]).toEqual(expected);
    const clean = await digest();
    expect(clean.market).toBe(before);

    const api = request(createWolfiehoodApp());
    const login = await api.post('/api/auth/login').send({ email: 'analyst@example.test', password: 'market-analyst-456' });
    expect(login.status).toBe(200);
    await query("UPDATE users SET username='Changed',cash=500 WHERE id=1");
    await query("INSERT INTO comments(author_id,list_id,body) VALUES (1,1,'Discard this comment')");
    await query('INSERT INTO list_likes(list_id,user_id) VALUES (1,1)');
    await query('INSERT INTO comment_likes(comment_id,user_id) SELECT id,1 FROM comments');
    await query("INSERT INTO lists(owner_id,description) VALUES (1,'Discard this draft')");
    expect(await generateSample(options)).toMatchObject(expected);
    expect(await digest()).toEqual(clean);
    // Empty tables must restart at 1 as well, rather than skipping an identity.
    const [comment] = await query<{ id: number }>("INSERT INTO comments(author_id,list_id,body) VALUES (1,1,'Fresh') RETURNING id");
    expect(comment.id).toBe(1);
});

it('rejects the small browser sample profile outside test environments', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
        await expect(generateSample({ seed: 'browser', anchor: new Date(), reset: true, profile: 'browser' }))
            .rejects.toThrow('restricted to test environments');
    } finally {
        vi.unstubAllEnvs();
    }
});
