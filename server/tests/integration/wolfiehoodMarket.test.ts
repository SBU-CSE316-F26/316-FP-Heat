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
            { T: 'ABc', o: 20, h: 22, l: 19, c: 21, v: 200 },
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
        if (url.includes('/submissions/')) return Response.json({ filings: { recent: {
            form: ['10-K'], reportDate: ['2025-12-31'], filingDate: ['2026-02-01'], accessionNumber: ['annual']
        } } });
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
    expect(await importFundamentals(agent, 'ABC', transport, async () => {},
        { year: 2025, years: 1, asOf: new Date('2026-11-13') }))
        .toMatchObject({ updated: 1, skipped: 0, exceptionIssuers: 0 });
    expect(transport.mock.calls.some(([url]) => String(url).includes('/submissions/CIK0000000042.json'))).toBe(true);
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
        { asOf: new Date('2026-11-13T23:59:59Z') })).toMatchObject({ updated: 1, skipped: 0 });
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
        { asOf: new Date('2026-11-13T23:59:59Z') })).toMatchObject({ updated: 1, skipped: 0 });
    expect((await query("SELECT fiscal_end::text,revenue::float,assets::float FROM stock_fundamentals WHERE stock_id=(SELECT id FROM stocks WHERE symbol='EARLY')"))[0])
        .toEqual({ fiscal_end: '2026-01-31', revenue: 500, assets: 800 });
});

it('uses the latest filed annual period in a full import when only the older period has a USD frame', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ('RECENT','Recent Annual Issuer','STOCK')");
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ one: { ticker: 'RECENT', cik_str: 800 } });
        if (url.includes('/frames/')) return Response.json({ data: url.endsWith('/Revenues/USD/CY2024.json')
            ? [{ cik: 800, start: '2024-01-01', end: '2024-12-31', val: 100 }] : [] });
        if (url.endsWith('/submissions/CIK0000000800.json')) return Response.json({ filings: { recent: {
            form: ['20-F', '20-F'], reportDate: ['2026-09-30', '2024-12-31'],
            filingDate: ['2026-12-01', '2025-03-20'], accessionNumber: ['after-cutoff', 'old']
        }, files: [{ name: 'CIK0000000800-submissions-001.json', filingFrom: '2026-03-20', filingTo: '2026-03-20' }] } });
        if (url.endsWith('/submissions/CIK0000000800-submissions-001.json')) return Response.json({
            form: ['20-F'], reportDate: ['2025-12-31'], filingDate: ['2026-03-20'], accessionNumber: ['latest']
        });
        if (url.includes('/companyfacts/')) return Response.json({ facts: { 'ifrs-full': {
            Revenue: { units: { EUR: [{ start: '2025-01-01', end: '2025-12-31', filed: '2026-03-20',
                accn: 'latest', form: '20-F', val: 200 }] } }
        } } });
        throw new Error('Unexpected SEC request: ' + url);
    });
    expect(await importFundamentals('Project operator@example.test', undefined, transport, async () => {},
        { asOf: new Date('2026-11-23') })).toMatchObject({ updated: 1, exceptionIssuers: 1, filingReview: [] });
    const details = await request(createWolfiehoodApp()).get('/api/stocks/by-symbol/RECENT');
    expect(details.body.fundamentals).toMatchObject({ fiscalEnd: '2025-12-31', filedAt: '2026-03-20', currency: 'EUR', revenue: 200 });
});

it('imports missing IFRS and short-year annual reports and preserves reporting currency on the API', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ('EURO','Euro Issuer','STOCK'),('SHORT','Short Year Issuer','STOCK'),('NEW','New Issuer','STOCK')");
    await query("INSERT INTO stock_prices(stock_id,trading_date,open,high,low,close,volume) SELECT id,'2026-11-13',20,20,20,20,100 FROM stocks WHERE symbol='EURO'");
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ a: { ticker: 'EURO', cik_str: 777 }, b: { ticker: 'SHORT', cik_str: 778 }, c: { ticker: 'NEW', cik_str: 779 } });
        if (url.includes('/frames/')) return Response.json({ data: [] });
        if (url.includes('/submissions/')) {
            const none = url.includes('0000000779');
            return Response.json({ filings: { recent: { form: none ? [] : ['20-F'], filingDate: ['2026-03-20'],
                reportDate: ['2025-12-31'], accessionNumber: ['annual'] }, files: [] } });
        }
        const short = url.includes('0000000778');
        const fact = (val: number, extra = {}) => ({ start: short ? '2025-10-22' : '2025-01-01', end: '2025-12-31',
            filed: '2026-03-20', accn: 'annual', form: '20-F', val, ...extra });
        if (short) return Response.json({ facts: { 'us-gaap': { NetIncomeLoss: { units: { USD: [fact(-10), fact(-3, { start: '2025-12-01' })] } } } } });
        return Response.json({ facts: { 'ifrs-full': {
            Revenue: { units: { EUR: [fact(100)] } }, ProfitLoss: { units: { EUR: [fact(10)] } },
            BasicEarningsLossPerShare: { units: { 'EUR/shares': [fact(2)] } }
        } } });
    });
    const result = await importFundamentals('Project operator@example.test', undefined, transport, async () => {}, { year: 2026, years: 2, asOf: new Date('2026-11-15') });
    expect(result.updated).toBe(2);
    expect(result.missing).toContainEqual({ symbol: 'NEW', cik: 779, reason: 'No annual filing found through the selected cutoff.' });
    expect(transport.mock.calls.some(([url]) => String(url).includes('/companyfacts/CIK0000000779'))).toBe(false);
    const details = await request(createWolfiehoodApp()).get('/api/stocks/by-symbol/EURO');
    expect(details.body.fundamentals).toMatchObject({ currency: 'EUR', revenue: 100, fiscalEnd: '2025-12-31', periodStart: '2025-01-01' });
    expect(details.body.statistics.peRatio).toBeNull();
    expect((await query("SELECT period_start::text,net_income::float FROM stock_fundamentals WHERE stock_id=(SELECT id FROM stocks WHERE symbol='SHORT')"))[0])
        .toEqual({ period_start: '2025-10-22', net_income: -10 });
});

it('refreshes a targeted issuer to its latest annual period using the original filing', async () => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ('ARCH','Archive Issuer','STOCK')");
    const shell = '0000000810-26-000003';
    const latest = '0000000810-26-000002';
    const original = '0000000810-26-000001';
    const older = '0000000810-25-000001';
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ one: { ticker: 'ARCH', cik_str: 810 } });
        if (url.includes('/submissions/')) return Response.json({ filings: { recent: {
            form: ['20-F', '20-F/A', '20-F', '20-F'],
            reportDate: ['2026-06-03', '2025-12-31', '2025-12-31', '2024-12-31'],
            filingDate: ['2026-06-05', '2026-05-20', '2026-04-20', '2025-04-20'],
            accessionNumber: [shell, latest, original, older],
            primaryDocument: ['shell.htm', 'annual-amendment.htm', 'annual.htm', 'annual.htm']
        } } });
        if (url.includes('/companyfacts/')) return Response.json({ facts: { 'ifrs-full': {
            Revenue: { units: { EUR: [{ start: '2024-01-01', end: '2024-12-31', filed: '2025-04-20',
                accn: older, form: '20-F', val: 101 }] } }
        } } });
        if (url.endsWith('000000081026000003/index.json') || url.endsWith('000000081026000002/index.json')) {
            return Response.json({ directory: { item: [] } });
        }
        if (url.endsWith('/shell.htm')) return new Response(`<p>☐ ANNUAL REPORT PURSUANT TO SECTION 13</p>
            <p>&#9746; <b>SHELL COMPANY REPORT</b> PURSUANT TO SECTION 13</p>`, { headers: { 'Content-Type': 'text/html' } });
        if (url.endsWith('/annual-amendment.htm')) return new Response('', { status: 404 });
        if (url.endsWith('000000081026000001/index.json')) return Response.json({ directory: { item: [
            { name: '../unrelated_htm.xml' }, { name: 'annual_htm.xml' }, { name: 'annual_cal.xml' }
        ] } });
        if (url.endsWith('/annual_htm.xml')) return new Response(`<xbrl xmlns="http://www.xbrl.org/2003/instance"
            xmlns:ifrs="https://xbrl.ifrs.org/taxonomy/2025-03-27/ifrs-full" xmlns:iso="http://www.xbrl.org/2003/iso4217">
            <context id="annual"><entity><identifier scheme="http://www.sec.gov/CIK">0000000810</identifier></entity>
                <period><startDate>2025-01-01</startDate><endDate>2025-12-31</endDate></period></context>
            <unit id="eur"><measure>iso:EUR</measure></unit>
            <ifrs:Revenue contextRef="annual" unitRef="eur">200</ifrs:Revenue>
        </xbrl>`);
        throw new Error('Unexpected SEC request: ' + url);
    });
    const result = await importFundamentals('Project operator@example.test', ['ARCH'], transport, async () => {},
        { asOf: new Date('2026-11-23'), filingsOnly: true });
    expect(result).toMatchObject({ updated: 1, skipped: 0,
        filingReview: [{ symbol: 'ARCH', latestFiscalEnd: '2025-12-31', nonAnnualAccessions: [shell],
            report: { accession: original, currency: 'EUR', revenue: 200 } }] });
    const details = await request(createWolfiehoodApp()).get('/api/stocks/by-symbol/ARCH');
    expect(details.body.fundamentals).toMatchObject({ fiscalEnd: '2025-12-31', filedAt: '2026-04-20', currency: 'EUR', revenue: 200 });
    expect(transport.mock.calls.map(([url]) => String(url)).filter(url => url.includes('/frames/'))).toEqual([]);
});

it.each([
    { symbol: 'XOM', currentCik: 2115436, previousCik: 34088 },
    { symbol: 'NAVI', currentCik: 2152623, previousCik: 1593538 }
])('uses the verified predecessor for $symbol until the successor files a newer annual report', async ({
    symbol, currentCik, previousCik
}) => {
    const { importFundamentals } = await import('../../src/wolfiehood/data/importFundamentals');
    await query("INSERT INTO stocks(symbol,name,type) VALUES ($1,$1,'STOCK')", [symbol]);
    const predecessorAnnual = { form: '10-K', end: '2025-12-31', filed: '2026-02-18', accn: 'old-annual' };
    const successorAnnual = { form: '10-K', end: '2026-12-31', filed: '2027-02-18', accn: 'new-annual' };
    const successorQuarter = { form: '10-Q', end: '2026-09-30', filed: '2026-11-06', accn: 'quarter' };
    const predecessorAfterMerger = { form: '10-K', end: '2027-01-31', filed: '2027-02-19', accn: 'old-after-merger' };
    const transport = vi.fn<typeof fetch>(async input => {
        const url = String(input);
        if (url.includes('company_tickers')) return Response.json({ issuer: { ticker: symbol, cik_str: currentCik } });
        if (url.includes('/frames/')) return Response.json({ data: [] });
        const predecessor = url.endsWith(`CIK${String(previousCik).padStart(10, '0')}.json`);
        if (!predecessor && !url.endsWith(`CIK${String(currentCik).padStart(10, '0')}.json`)) {
            throw new Error('Unexpected SEC issuer: ' + url);
        }
        const filings = predecessor ? [predecessorAfterMerger, predecessorAnnual] : [successorAnnual, successorQuarter];
        if (url.includes('/submissions/')) return Response.json({ filings: { recent: {
            form: filings.map(filing => filing.form), reportDate: filings.map(filing => filing.end),
            filingDate: filings.map(filing => filing.filed), accessionNumber: filings.map(filing => filing.accn)
        } } });
        if (url.includes('/companyfacts/')) {
            const facts = filings.map(filing => ({ ...filing,
                start: filing.end.slice(0, 4) + '-01-01', val: predecessor ? 100 : 200 }));
            return Response.json({ facts: { 'us-gaap': { Revenues: { units: { USD: facts } } } } });
        }
        throw new Error('Unexpected SEC request: ' + url);
    });
    const getStock = () => request(createWolfiehoodApp()).get(`/api/stocks/by-symbol/${symbol}`);
    const importStock = (cutoff: string, filingsOnly: boolean) => importFundamentals(
        'Project operator@example.test', symbol, transport, async () => {}, { asOf: new Date(cutoff), filingsOnly }
    );

    expect(await importStock('2026-12-07', false)).toMatchObject({ updated: 1, skipped: 0 });
    expect((await getStock()).body.fundamentals).toMatchObject({ fiscalEnd: '2025-12-31', revenue: 100 });

    expect(await importStock('2027-03-01', true)).toMatchObject({ updated: 1, skipped: 0,
        filingReview: [{ cik: currentCik, latestFiscalEnd: '2026-12-31', report: { accession: successorAnnual.accn } }] });
    expect((await getStock()).body.fundamentals).toMatchObject({ fiscalEnd: '2026-12-31', revenue: 200 });
});
