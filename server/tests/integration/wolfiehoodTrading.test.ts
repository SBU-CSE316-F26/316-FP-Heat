import { afterAll, beforeAll, expect, it } from 'vitest';
import request from 'supertest';
import { query } from '../../src/db';
import { createWolfiehoodApp } from '../../src/wolfiehood/app';
import { migrateWolfiehood } from '../../src/wolfiehood/migrate';
import { startDatabaseWithMigrations, stopDatabase } from '../helpers/database';

beforeAll(async () => { await startDatabaseWithMigrations(migrateWolfiehood); });
afterAll(stopDatabase);

it('uses weighted cost, refuses invalid orders, and serializes exact-cash buys', async () => {
    const account = { email: 'trader@example.test', username: 'Trader', password: 'test-password', passwordConfirmation: 'test-password' };
    const app = createWolfiehoodApp();
    const user = request.agent(app);
    expect((await user.post('/api/auth/register').send(account)).status).toBe(201);
    expect((await user.post('/api/auth/login').send(account)).status).toBe(200);
    await query("INSERT INTO stocks (symbol,name,type) VALUES ('FILL','Fill Fixture','STOCK'), ('NOP','No Price','ETF')");
    async function price(date: string, close: number) {
        await query(`INSERT INTO stock_prices (stock_id,trading_date,open,high,low,close,volume)
                     VALUES (1,$1,$2,$2,$2,$2,100)`, [date, close]);
    }
    const order = (side: string, shares: unknown, stockId = 1) =>
        user.post('/api/trades').send({ side, shares, stockId });

    await price('2026-11-25', 100);
    expect((await order('BUY', 10)).body.trade.fillPrice).toBe(100);
    await price('2026-11-27', 200);
    expect((await order('BUY', 10)).status).toBe(201);
    expect((await order('SELL', 4)).status).toBe(201);
    const result = await user.get('/api/portfolio');
    expect(result.body).toMatchObject({ cash: 97800, equity: 101000, holdingsValue: 3200, tradeTotal: 3,
        positions: [{ shares: 16, averageCost: 150 }] });
    expect(result.body.totalReturn).toBeCloseTo(0.01);
    for (const shares of [0, -1, 1.5, '2']) expect((await order('BUY', shares)).status).toBe(400);
    expect((await order('SELL', 17)).status).toBe(409);
    expect((await order('BUY', 1, 2)).status).toBe(409);
    expect((await user.get('/api/portfolio')).body).toEqual(result.body);
    expect((await request(app).post('/api/portfolio/reset')).status).toBe(401);

    expect((await user.post('/api/portfolio/reset')).status).toBe(200);
    const concurrent = await Promise.all([order('BUY', 500), order('BUY', 500)]);
    expect(concurrent.map(response => response.status).sort()).toEqual([201, 409]);
    expect((await user.get('/api/portfolio')).body).toMatchObject({ cash: 0, tradeTotal: 1, positions: [{ shares: 500 }] });
    expect((await order('SELL', 500)).status).toBe(201);
    expect((await user.get('/api/portfolio')).body).toMatchObject({ cash: 100000, tradeTotal: 2, positions: [] });
});
