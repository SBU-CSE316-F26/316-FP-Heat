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
    expect((await request(createWolfiehoodApp()).get('/api/markets/overview')).status).toBe(503);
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
            { T: 'ETF', o: 10, h: 12, l: 9, c: 11, v: 100 },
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
    for (const sort of ['symbol', 'name']) {
        for (const order of ['asc', 'desc']) {
            const sorted = await api.get('/api/stocks').query({ sort, order });
            const quoted = order === 'asc' ? ['ABC', 'ETF'] : ['ETF', 'ABC'];
            expect(sorted.status).toBe(200);
            expect(sorted.body.items.map((item: { symbol: string }) => item.symbol)).toEqual([...quoted, 'DOW']);
        }
    }
    expect((await api.get('/api/stocks?sort=bogus')).status).toBe(400);
});

it('imports annual SEC frames in batches with fallback concepts and matching instant dates', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ one: { ticker: 'ABC', cik_str: 42 } });
        if (url.includes('/Revenues/')) return Response.json({ data: [
            { cik: 42, start: '2025-01-01', end: '2025-12-31', val: 1000 },
            { cik: 999, start: '2025-01-01', end: '2025-12-31', val: 9999 }
        ] });
        if (url.includes('/RevenueFrom')) return Response.json({ data: [
            { cik: 42, start: '2025-10-01', end: '2025-12-31', val: 123 }
        ] });
        if (url.includes('/Assets/') && url.endsWith('Q4I.json')) return Response.json({
            data: [{ cik: 42, end: '2025-12-31', val: 2000 }]
        });
        if (url.includes('/SalesRevenueNet/')) return new Response('', { status: 404 });
        return Response.json({ data: [] });
    });
    const agent = 'School project operator@example.test';
    expect(await importFundamentals(agent, 'ABC', transport, async () => {}, { year: 2025, years: 1 }))
        .toEqual({ updated: 1, skipped: 0 });
    expect(transport.mock.calls.every(([url]) => !String(url).includes('companyfacts'))).toBe(true);
    expect(transport.mock.calls[1][1]?.headers).toMatchObject({ 'User-Agent': agent });
    const details = await request(createWolfiehoodApp()).get('/api/stocks/by-symbol/abc');
    expect(details.body.fundamentals).toMatchObject({ fiscalYear: 2025, revenue: 1000, assets: 2000, eps: null });
});

it('downloads a complete universe without manual snapshots and leaves it intact on bad downloads', async () => {
    const { dow30 } = await import('../../src/wolfiehood/data/universeSources');
    const { importUniverse } = await import('../../src/wolfiehood/data/importMarket');
    const csv = 'Symbol,Name,Sector\n' + Array.from({ length: 500 }, (_, i) =>
        (i === 0 ? 'BRK-B' : 'S' + i) + ',"Company, ' + i + '",Technology').join('\n');
    const transport = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(csv))
        .mockResolvedValueOnce(new Response('Symbol|Security Name|Test Issue|ETF\nABC|ABC Company|N|N\n'))
        .mockResolvedValueOnce(new Response('ACT Symbol|Security Name|Exchange|Test Issue|ETF\n'
            + [...dow30.map(row => row.symbol), 'BRK.B', ...Array.from({ length: 499 }, (_, i) => 'S' + (i + 1))]
                .map(symbol => `${symbol}|${symbol} Company|N|N|N`).join('\n') + '\nOUTSIDE|Excluded ETF|P|N|Y\n'));
    expect(await importUniverse(undefined, undefined, transport)).toBeGreaterThanOrEqual(530);
    const before = await query('SELECT * FROM stocks ORDER BY id');
    const bad = vi.fn<typeof fetch>().mockResolvedValue(new Response('Symbol,Name,Sector\nONLY,One,Technology'));
    await expect(importUniverse(undefined, undefined, bad)).rejects.toThrow('incomplete');
    expect(await query('SELECT * FROM stocks ORDER BY id')).toEqual(before);
    expect(transport.mock.calls[0][0]).toContain('constituents.csv');
    expect(transport.mock.calls[1][0]).toContain('nasdaqlisted.txt');
    expect(transport.mock.calls[2][0]).toContain('otherlisted.txt');
    expect(await query("SELECT symbol,exchange,type,is_nasdaq FROM stocks WHERE symbol='BRK.B'"))
        .toEqual([{ symbol: 'BRK.B', exchange: 'NYSE', type: 'STOCK', is_nasdaq: false }]);
    expect(await query("SELECT 1 FROM stocks WHERE symbol='OUTSIDE'")).toEqual([]);
    const failedOther = vi.fn<typeof fetch>()
        .mockResolvedValueOnce(new Response(csv))
        .mockResolvedValueOnce(new Response('Symbol|Security Name|Test Issue|ETF\nABC|ABC Company|N|N\n'))
        .mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(importUniverse(undefined, undefined, failedOther)).rejects.toThrow('HTTP 403');
    expect(await query('SELECT * FROM stocks ORDER BY id')).toEqual(before);
});

it('parses both directory formats, maps listing exchanges and rejects malformed input', async () => {
    const { parseOtherListed } = await import('../../src/wolfiehood/data/importMarket');
    const { parseSp500 } = await import('../../src/wolfiehood/data/universeSources');
    const header = 'ACT Symbol|Security Name|Exchange|Test Issue|ETF\n';
    const rows = parseOtherListed(header + 'X|Example|P|N|Y\nTEST|Test|N|Y|N\nFile Creation Time: now||||');
    expect(rows).toMatchObject([{ symbol: 'X', exchange: 'NYSE Arca', type: 'ETF', is_nasdaq: false }]);
    expect(() => parseOtherListed(header + 'X|Example|UNKNOWN|N|N')).toThrow('Unknown exchange');
    expect(() => parseOtherListed(header + 'X|Example|N||N')).toThrow('test issue');
    const csv = 'Symbol,Security,GICS Sector\n' + Array.from({ length: 500 }, (_, i) =>
        `S${i},Company ${i},Technology`).join('\n');
    expect(parseSp500(csv)).toHaveLength(500);
});


it('includes current-year annual reports and matches non-calendar fiscal ends across frames', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ one: { ticker: 'ABC', cik_str: 42 } });
        if (url.includes('/RevenueFrom') && url.endsWith('/CY2025.json')) return Response.json({ data: [
            { cik: 42, start: '2024-09-29', end: '2025-09-27', val: 100 }
        ] });
        if (url.includes('/Revenues/') && url.endsWith('/CY2026.json')) return Response.json({ data: [
            { cik: 42, start: '2025-09-28', end: '2026-09-26', val: 200 },
            { cik: 42, start: '2026-01-01', end: '2026-12-31', val: 999 },
            { cik: 42, start: '2026-07-01', end: '2026-09-30', val: 1234 }
        ] });
        if (url.includes('/Assets/') && url.endsWith('/CY2026Q3I.json')) return Response.json({ data: [
            { cik: 42, end: '2026-09-26', val: 300 }
        ] });
        if (url.includes('/Liabilities/') && url.endsWith('/CY2026Q3I.json')) return Response.json({ data: [
            { cik: 42, end: '2026-09-30', val: 888 }
        ] });
        if (url.endsWith('/CY2026Q4I.json')) return new Response('', { status: 404 });
        return Response.json({ data: [] });
    });
    expect(await importFundamentals('Project operator@example.test', 'ABC', transport, async () => {},
        { asOf: new Date('2026-11-13T23:59:59Z') })).toEqual({ updated: 1, skipped: 0 });
    expect(transport.mock.calls.some(([url]) => String(url).endsWith('/CY2026.json'))).toBe(true);
    expect((await query("SELECT fiscal_end::text,revenue::float,assets::float,liabilities FROM stock_fundamentals WHERE stock_id=(SELECT id FROM stocks WHERE symbol='ABC') ORDER BY fiscal_end DESC LIMIT 1"))[0])
        .toEqual({ fiscal_end: '2026-09-26', revenue: 200, assets: 300, liabilities: null });
});

it('finds early-year fiscal ends aligned to the preceding annual calendar frame', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ('EARLY','Early fiscal year','STOCK')");
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ one: { ticker: 'EARLY', cik_str: 99 } });
        if (url.includes('/Revenues/') && url.endsWith('/CY2025.json')) return Response.json({ data: [
            { cik: 99, start: '2025-02-02', end: '2026-01-31', val: 500 }
        ] });
        if (url.includes('/Assets/') && url.endsWith('/CY2026Q1I.json')) return Response.json({ data: [
            { cik: 99, end: '2026-01-31', val: 800 }
        ] });
        return Response.json({ data: [] });
    });
    expect(await importFundamentals('Project operator@example.test', 'EARLY', transport, async () => {},
        { asOf: new Date('2026-11-13T23:59:59Z') })).toEqual({ updated: 1, skipped: 0 });
    expect((await query("SELECT fiscal_end::text,revenue::float,assets::float FROM stock_fundamentals WHERE stock_id=(SELECT id FROM stocks WHERE symbol='EARLY')"))[0])
        .toEqual({ fiscal_end: '2026-01-31', revenue: 500, assets: 800 });
});
