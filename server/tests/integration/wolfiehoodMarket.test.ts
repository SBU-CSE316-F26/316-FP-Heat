import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import { query } from '../../src/db';
import { createWolfiehoodApp } from '../../src/wolfiehood/app';
import { importPrices, syncUniverse } from '../../src/wolfiehood/data/importMarket';
import { migrateWolfiehood } from '../../src/wolfiehood/migrate';
import { startDatabaseWithMigrations, stopDatabase } from '../helpers/database';

beforeAll(async () => { await startDatabaseWithMigrations(migrateWolfiehood); });
afterAll(stopDatabase);

it('merges universe members and resumes grouped prices using committed dates only', async () => {
    const directory = 'Symbol|Security Name|Test Issue|ETF\nABC|ABC Company|N|N\nETF|ETF Company|N|Y\nTEST|Test issue|Y|N\n';
    const constituents = {
        sp500: [{ symbol: 'ABC', name: 'ABC Company', sector: 'Technology' }],
        dow30: [{ symbol: 'ABC', name: 'ABC Company' }, { symbol: 'DOW', name: 'Dow Company' }]
    };
    expect(await syncUniverse(directory, constituents)).toBe(3);
    expect(await syncUniverse(directory, constituents)).toBe(3);

    const transport = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response('', { status: 429, headers: { 'Retry-After': '15' } }))
        .mockResolvedValueOnce(Response.json({ status: 'OK', results: [
            { T: 'ABC', o: 10, h: 12, l: 9, c: 11, v: 100 },
            { T: 'OUTSIDE', o: 8, h: 9, l: 7, c: 8, v: 100 }
        ] }))
        .mockResolvedValueOnce(new Response('', { status: 403 }))
        .mockResolvedValueOnce(Response.json({ status: 'OK', resultsCount: 0 }));
    const delay = vi.fn(async () => {});
    const options = { from: '2026-11-27', through: '2026-11-28', key: 'test-key', transport, delay };
    await expect(importPrices(options)).rejects.toThrow('HTTP 403');
    expect(delay).toHaveBeenCalledWith(15000);
    const completed = await query<{ trading_date: string }>('SELECT trading_date FROM price_import_days');
    expect(completed.map(row => row.trading_date)).toEqual(['2026-11-27']);
    expect(await importPrices(options)).toEqual({ days: 1, rows: 0 });
    expect(String(transport.mock.calls.at(-1)?.[0])).toContain('2026-11-28');
    expect(await importPrices(options)).toEqual({ days: 0, rows: 0 });

    const api = request(createWolfiehoodApp());
    const result = await api.get('/api/stocks?index=DOW30&sort=price&order=asc');
    expect(result.status).toBe(200);
    expect(result.body.items).toMatchObject([{ symbol: 'ABC', latestPrice: 11 }, { symbol: 'DOW', latestPrice: null }]);
    expect((await api.get('/api/stocks?sort=bogus')).status).toBe(400);
});
