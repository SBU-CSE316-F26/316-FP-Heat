import { setTimeout as sleep } from 'node:timers/promises';
import { query, withTransaction } from '../../db';
import { fetchWithRetry, stockSymbol } from './importMarket';
import { annualFilings, selectAnnualReport, type AnnualReport } from './annualReports';
import { readAnnualArchive } from './annualXbrl';

const predecessorFilings = new Map([
    // ExxonMobil: https://www.sec.gov/Archives/edgar/data/2115436/000119312526291990/d71068d8k12b.htm
    [2115436, { cik: 34088, before: '2026-07-01' }],
    // Navient: https://www.sec.gov/Archives/edgar/data/1593538/000119312526436992/d152331dposasr.htm
    [2152623, { cik: 1593538, before: '2026-10-28' }]
]);

const fields = {
    revenue: ['USD', false, 'RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet'],
    netIncome: ['USD', false, 'NetIncomeLoss', 'ProfitLoss'],
    eps: ['USD-per-shares', false, 'EarningsPerShareDiluted', 'EarningsPerShareBasic'],
    assets: ['USD', true, 'Assets'],
    liabilities: ['USD', true, 'Liabilities'],
    equity: ['USD', true, 'StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
    sharesOutstanding: ['shares', true, 'CommonStockSharesOutstanding']
} as const;

interface FrameFact {
    cik: number;
    start?: string;
    end: string;
    val: number;
}

type Field = keyof typeof fields;
type AnnualValues = Record<Field, number | null>;
type YearValues = Map<number, Map<string, AnnualValues>>;

function emptyValues(): AnnualValues {
    return { revenue: null, netIncome: null, eps: null, assets: null, liabilities: null, equity: null, sharesOutstanding: null };
}

export async function importFundamentals(
    agent: string, symbols?: string | string[], transport = fetch, delay: (ms: number) => Promise<void> = sleep,
    options: { year?: number; years?: number; asOf?: Date; includeExceptions?: boolean; filingsOnly?: boolean } = {}
) {
    if (!/[^@\s]+@[^@\s]+\.[^@\s]+/.test(agent)) throw new Error('Set SEC_USER_AGENT to a name and contact email.');
    const asOf = options.asOf ?? new Date();
    if (!Number.isFinite(asOf.getTime())) throw new Error('Provide a valid fundamentals cutoff.');
    // SEC frames align by calendar period, not by a company's fiscal-year label.
    // Include the current frame: a September year-end can already have reported.
    const latestYear = options.year ?? asOf.getUTCFullYear();
    const years = options.years ?? 3;
    if (!Number.isInteger(latestYear) || latestYear < 2009 || !Number.isInteger(years) || years < 1 || years > 10) {
        throw new Error('Choose a valid SEC annual frame range.');
    }
    const oldestEnd = String(latestYear - years + 1) + '-01-01';
    const cutoff = asOf.toISOString().slice(0, 10);
    const requested = symbols === undefined ? null : [...new Set([symbols].flat().map(stockSymbol))];
    if (options.filingsOnly && !requested?.length) throw new Error('Choose securities for the filing-only refresh.');
    const stocks = await query<{ id: number; symbol: string }>(
        "SELECT id, symbol FROM stocks WHERE active AND type = 'STOCK' AND ($1::text[] IS NULL OR symbol = ANY($1)) ORDER BY symbol",
        [requested]
    );
    if (!stocks.length) throw new Error('No matching securities. Import the stock universe first.');
    if (requested && stocks.length !== requested.length) {
        const found = new Set(stocks.map(stock => stock.symbol));
        throw new Error('No matching active stock for: ' + requested.filter(symbol => !found.has(symbol)).join(', '));
    }
    const headers = { 'User-Agent': agent, Accept: 'application/json' };
    const listing = await fetchWithRetry('https://www.sec.gov/files/company_tickers.json', headers, transport, delay);
    const records = await listing.json() as Record<string, { ticker: string; cik_str: number }>;
    const ciks = new Map(Object.values(records).map(row => [stockSymbol(row.ticker), row.cik_str]));
    const wanted = new Set(stocks.map(stock => ciks.get(stock.symbol)).filter((cik): cik is number => cik !== undefined));
    const annual: YearValues = new Map();
    for (let year = latestYear; !options.filingsOnly && year > latestYear - years; year--) {
        for (const [field, [unit, instant, ...concepts]] of Object.entries(fields) as [Field, readonly [string, boolean, ...string[]]][]) {
            const periods = instant ? [1, 2, 3, 4].map(quarter => `CY${year}Q${quarter}I`) : [`CY${year}`];
            for (const concept of concepts) {
                for (const period of periods) {
                    await delay(150);
                    let response: Response;
                    try {
                        response = await fetchWithRetry(
                            `https://data.sec.gov/api/xbrl/frames/us-gaap/${concept}/${unit}/${period}.json`,
                            headers, transport, delay
                        );
                    } catch (error) {
                        if (error instanceof Error && error.message.includes('HTTP 404')) continue;
                        throw error;
                    }
                    const payload = await response.json() as { data?: FrameFact[] };
                    if (!Array.isArray(payload.data)) throw new Error('Unexpected SEC frame payload.');
                    for (const fact of payload.data) {
                        if (!wanted.has(fact.cik)) continue;
                        const end = new Date(fact.end + 'T00:00:00Z');
                        if (!Number.isFinite(fact.val) || !Number.isFinite(end.getTime()) || end.toISOString().slice(0, 10) !== fact.end) {
                            throw new Error('Invalid SEC frame fact.');
                        }
                        if (fact.end > cutoff) continue;
                        if (!instant) {
                            const duration = (end.getTime() - Date.parse(fact.start ?? '')) / 86400000;
                            if (duration < 335 || duration > 395 || !Number.isFinite(duration)) continue;
                        }
                        const dates = annual.get(fact.cik) ?? new Map<string, AnnualValues>();
                        const values = dates.get(fact.end) ?? emptyValues();
                        // Earlier concepts have priority when the SEC exposes the same value under multiple tags.
                        if (values[field] === null) values[field] = fact.val;
                        dates.set(fact.end, values);
                        annual.set(fact.cik, dates);
                    }
                }
            }
        }
    }

    const reports = new Map<number, AnnualReport>();
    const missing: { symbol: string; cik: number | null; reason: string }[] = [];
    const filingResults = new Map<string, { report: AnnualReport | null; reason: string; latestFiscalEnd?: string; nonAnnualAccessions: string[] }>();
    let exceptionIssuers = 0;

    async function readFilings(cik: number, fiscalEnd?: string, before?: string) {
        const key = `${cik}:${fiscalEnd ?? ''}:${before ?? ''}`;
        const cached = filingResults.get(key);
        if (cached) return cached;

        const id = String(cik).padStart(10, '0');
        await delay(150);
        const response = await fetchWithRetry('https://data.sec.gov/submissions/CIK' + id + '.json', headers, transport, delay);
        const submissions = await response.json() as any;
        const inRange = ({ end }: { end: string }) =>
            end >= oldestEnd && (!fiscalEnd || end > fiscalEnd) && (!before || end < before);
        const filings = annualFilings(submissions.filings?.recent, cutoff).filter(inRange);
        // Archived submissions are grouped by filing date, so their fiscal ends can overlap the recent page.
        for (const file of submissions.filings?.files ?? []) {
            if (file.filingFrom > cutoff || file.filingTo < oldestEnd || (fiscalEnd && file.filingTo <= fiscalEnd)) continue;
            if (!/^[A-Za-z0-9.-]+\.json$/.test(file.name)) throw new Error('Invalid SEC filing archive name.');
            await delay(150);
            const archive = await fetchWithRetry('https://data.sec.gov/submissions/' + file.name, headers, transport, delay);
            filings.push(...annualFilings(await archive.json(), cutoff).filter(inRange));
        }
        filings.sort((a, b) => b.end.localeCompare(a.end) || b.filed.localeCompare(a.filed));
        if (!fiscalEnd || filings.length) exceptionIssuers++;
        let report: AnnualReport | null = null;
        let reason = 'No annual filing found through the selected cutoff.';
        let latestFiscalEnd: string | undefined = filings[0]?.end;
        const nonAnnualAccessions: string[] = [];
        if (filings.length) {
            reason = 'Annual filing has no supported, consistently denominated standard facts.';
            await delay(150);
            try {
                const facts = await fetchWithRetry('https://data.sec.gov/api/xbrl/companyfacts/CIK' + id + '.json', headers, transport, delay);
                report = selectAnnualReport(await facts.json(), filings, cutoff);
            } catch (error) {
                if (!(error instanceof Error && error.message.includes('HTTP 404'))) throw error;
            }
            for (const end of new Set(filings.map(filing => filing.end))) {
                latestFiscalEnd = end;
                if (report?.fiscalEnd === end) break;
                const candidates = filings.filter(filing => filing.end === end);
                const archive = await readAnnualArchive(cik, candidates, headers, transport, delay);
                if (archive.nonAnnual) {
                    nonAnnualAccessions.push(...candidates.map(filing => filing.accession));
                    latestFiscalEnd = undefined;
                    continue;
                }
                if (archive.report) report = archive.report;
                else if (archive.reason) reason = archive.reason;
                break;
            }
        }
        const result = { report, reason, latestFiscalEnd, nonAnnualAccessions };
        filingResults.set(key, result);
        return result;
    }

    const filingReview: { symbol: string; cik: number; latestFiscalEnd: string; report: AnnualReport | null;
        nonAnnualAccessions?: string[]; reason?: string }[] = [];
    for (const stock of stocks) {
        const cik = ciks.get(stock.symbol);
        const entries = cik === undefined ? undefined : annual.get(cik);
        const fiscalEnd = [...(entries?.keys() ?? [])].filter(end => {
            const values = entries!.get(end)!;
            return values.revenue !== null || values.netIncome !== null || values.eps !== null;
        }).sort().at(-1);
        if (fiscalEnd) {
            reports.set(stock.id, { ...entries!.get(fiscalEnd)!, fiscalEnd, currency: 'USD', standard: 'us-gaap',
                periodStart: null, filedAt: null, accession: null });
        }
        if (cik === undefined) {
            missing.push({ symbol: stock.symbol, cik: null, reason: 'No SEC ticker-to-CIK match.' });
            continue;
        }
        if (options.includeExceptions === false) {
            if (!fiscalEnd) missing.push({ symbol: stock.symbol, cik, reason: 'No annual USD frame; exception lookup was disabled.' });
            continue;
        }
        let filingCik = cik;
        let result = await readFilings(cik, fiscalEnd);
        const predecessor = predecessorFilings.get(cik);
        if (predecessor) {
            const previous = await readFilings(predecessor.cik, fiscalEnd, predecessor.before);
            if (previous.latestFiscalEnd && (!result.latestFiscalEnd || previous.latestFiscalEnd > result.latestFiscalEnd)) {
                filingCik = predecessor.cik;
                result = previous;
            }
        }
        const latest = result.report?.fiscalEnd === result.latestFiscalEnd;
        if (result.latestFiscalEnd && (options.filingsOnly || !latest)) {
            filingReview.push({ symbol: stock.symbol, cik: filingCik, latestFiscalEnd: result.latestFiscalEnd,
                report: result.report,
                ...(result.nonAnnualAccessions.length ? { nonAnnualAccessions: result.nonAnnualAccessions } : {}),
                ...(!latest ? { reason: result.reason } : {}) });
        }
        if (result.report && (latest || !options.filingsOnly)) reports.set(stock.id, result.report);
        else if (!fiscalEnd) missing.push({ symbol: stock.symbol, cik, reason: result.reason });
    }

    let updated = 0;
    await withTransaction(async client => {
        for (const [stockId, report] of reports) {
            const write = await client.query(`INSERT INTO stock_fundamentals (stock_id, fiscal_end, revenue, net_income, eps,
                assets, liabilities, equity, shares_outstanding, currency, period_start, filed_at, reporting_standard, source_accession)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
                ON CONFLICT (stock_id, fiscal_end) DO UPDATE SET revenue = excluded.revenue, net_income = excluded.net_income,
                eps = excluded.eps, assets = excluded.assets, liabilities = excluded.liabilities,
                equity = excluded.equity, shares_outstanding = excluded.shares_outstanding,
                currency = excluded.currency, period_start = excluded.period_start, filed_at = excluded.filed_at,
                reporting_standard = excluded.reporting_standard, source_accession = excluded.source_accession
                WHERE stock_fundamentals.source_accession IS NULL OR excluded.source_accession IS NOT NULL`,
                [stockId, report.fiscalEnd, report.revenue, report.netIncome, report.eps, report.assets,
                    report.liabilities, report.equity, report.sharesOutstanding, report.currency, report.periodStart,
                    report.filedAt, report.standard, report.accession]);
            updated += write.rowCount ?? 0;
        }
    });
    return { updated, skipped: missing.length, exceptionIssuers, missing, filingReview };
}
