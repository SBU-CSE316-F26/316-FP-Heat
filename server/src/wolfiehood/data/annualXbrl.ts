import { SaxesParser, type SaxesTagNS } from 'saxes';
import { annualConcepts, validDate, type AnnualField, type AnnualFiling, type AnnualReport } from './annualReports';
import { fetchWithRetry } from './importMarket';

const xbrl = 'http://www.xbrl.org/2003/instance';
const iso4217 = 'http://www.xbrl.org/2003/iso4217';
const fields = Object.keys(annualConcepts) as AnnualField[];
const supported = new Set<string>(Object.values(annualConcepts).flat());
supported.add('CurrentAssets');
supported.add('NoncurrentAssets');
const durations = new Set<AnnualField>(['revenue', 'netIncome', 'eps']);
const metadata = new Set(['DocumentPeriodEndDate', 'DocumentReportingCurrencyISOCode', 'DocumentTransitionReport']);

interface Context {
    cik?: string;
    start?: string;
    end?: string;
    instant: boolean;
    dimensional: boolean;
}

interface Fact {
    standard: string;
    concept: string;
    context: string;
    unit: string;
    value: number;
}

function taxonomy(uri: string) {
    if (/^https?:\/\/fasb\.org\/us-gaap\/\d{4}(?:-\d{2}-\d{2})?$/.test(uri)) return 'us-gaap';
    if (/^https?:\/\/xbrl\.ifrs\.org\/taxonomy\/[^/]+\/ifrs-full$/.test(uri)) return 'ifrs-full';
    if (/^https?:\/\/xbrl\.sec\.gov\/dei\/\d{4}(?:-\d{2}-\d{2})?$/.test(uri)) return 'dei';
    return null;
}

function readInstance(xml: string, filing: AnnualFiling, cik: number) {
    const parser = new SaxesParser({ xmlns: true });
    const contexts = new Map<string, Context>();
    const units = new Map<string, string>();
    const facts: Fact[] = [];
    const document = new Map<string, string>();
    const tags: SaxesTagNS[] = [];
    let context: Context | undefined;
    let measure: { numerator: string[]; denominator: string[]; divided: boolean } | undefined;
    let capture: { depth: number; value: string } | undefined;

    parser.on('doctype', () => { throw new Error('Unexpected document type in SEC XBRL.'); });
    parser.on('opentag', tag => {
        tags.push(tag);
        if (tags.length === 1 && (tag.uri !== xbrl || tag.local !== 'xbrl')) {
            throw new Error('Unexpected SEC XBRL root.');
        }
        if (tag.uri === xbrl && tags.length === 2) {
            if (tag.local === 'context') context = { instant: false, dimensional: false };
            if (tag.local === 'unit') measure = { numerator: [], denominator: [], divided: false };
        }
        if (tag.uri === xbrl && context && (tag.local === 'segment' || tag.local === 'scenario')) context.dimensional = true;
        if (tag.uri === xbrl && measure && tag.local === 'divide') measure.divided = true;
        const standard = taxonomy(tag.uri);
        if ((tag.uri === xbrl && (
            (context && ['identifier', 'startDate', 'endDate', 'instant'].includes(tag.local)) ||
            (measure && tag.local === 'measure')
        )) || (tags.length === 2 && standard && (supported.has(tag.local) || metadata.has(tag.local)))) {
            capture = { depth: tags.length, value: '' };
        }
    });
    parser.on('text', text => { if (capture) capture.value += text; });
    parser.on('closetag', tag => {
        const atRoot = tags.length === 2;
        if (capture?.depth === tags.length) {
            const value = capture.value.trim();
            capture = undefined;
            if (tag.uri === xbrl && context) {
                if (tag.local === 'identifier' && /^\d+$/.test(value)) context.cik = value;
                if (tag.local === 'startDate') context.start = value;
                if (tag.local === 'endDate' || tag.local === 'instant') context.end = value;
                if (tag.local === 'instant') context.instant = true;
            }
            if (tag.uri === xbrl && measure && tag.local === 'measure') {
                const [prefix, local] = value.includes(':') ? value.split(':', 2) : ['', value];
                const uri = parser.resolve(prefix);
                const name = uri === iso4217 && /^[A-Z]{3}$/.test(local) ? local
                    : uri === xbrl && local === 'shares' ? 'shares' : '';
                const values = tags.at(-2)?.local === 'unitDenominator' ? measure.denominator : measure.numerator;
                values.push(name);
            }
            const standard = atRoot ? taxonomy(tag.uri) : null;
            if (standard === 'dei' && metadata.has(tag.local)) document.set(tag.local, value);
            if (standard && supported.has(tag.local) && /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/i.test(value)) {
                const contextRef = tag.attributes.contextRef?.value;
                const unitRef = tag.attributes.unitRef?.value;
                const number = Number(value);
                if (contextRef && unitRef && Number.isFinite(number)) {
                    facts.push({ standard, concept: tag.local, context: contextRef, unit: unitRef, value: number });
                }
            }
        }
        const id = tag.attributes.id?.value;
        if (atRoot && tag.uri === xbrl && tag.local === 'context' && context) {
            if (id && Number(context.cik) === cik && !context.dimensional && context.end === filing.end
                && (context.instant || (validDate(context.start) && context.start < filing.end))) contexts.set(id, context);
            context = undefined;
        }
        if (atRoot && tag.uri === xbrl && tag.local === 'unit' && measure) {
            const { numerator, denominator, divided } = measure;
            if (id && numerator.length === 1 && numerator[0]) {
                if (!divided) units.set(id, numerator[0]);
                if (divided && numerator[0] !== 'shares' && denominator.length === 1 && denominator[0] === 'shares') {
                    units.set(id, numerator[0] + '/shares');
                }
            }
            measure = undefined;
        }
        tags.pop();
    });
    parser.write(xml).close();
    return { contexts, units, facts, document };
}

export function parseAnnualInstance(xml: string, filing: AnnualFiling, cik: number): AnnualReport | null {
    const { contexts, units, facts, document } = readInstance(xml, filing, cik);
    const declaredEnd = document.get('DocumentPeriodEndDate');
    if (declaredEnd && declaredEnd !== filing.end) return null;
    const usable = facts.flatMap(fact => {
        const context = contexts.get(fact.context);
        const unit = units.get(fact.unit);
        return context && unit ? [{ ...fact, context, unit }] : [];
    });
    const cutoff = Date.parse(filing.end);
    const starts = [...contexts.values()].flatMap(context =>
        context.start && cutoff - Date.parse(context.start) <= 395 * 86400000 ? [context.start] : []);
    const firstStart = starts.sort()[0];
    const periodStart = firstStart && (cutoff - Date.parse(firstStart) >= 335 * 86400000 ||
        document.get('DocumentTransitionReport') === 'true') ? firstStart : null;

    // The declared currency wins. Where the issuer gives convenience translations,
    // use the currency of the first matching statement fact in document order.
    const ordered = [
        ...usable.filter(fact => periodStart && fact.context.start === periodStart && fact.standard !== 'dei'),
        ...usable.filter(fact => fact.context.instant && fact.standard !== 'dei')
    ];
    const declaredCurrency = document.get('DocumentReportingCurrencyISOCode');
    const selected = ordered.find(fact => /^[A-Z]{3}(\/shares)?$/.test(fact.unit)
        && (!declaredCurrency || fact.unit.split('/')[0] === declaredCurrency));
    if (!selected) return null;
    const currency = selected.unit.split('/')[0];
    const standard = selected.standard;
    const report: AnnualReport = {
        fiscalEnd: filing.end, periodStart, filedAt: filing.filed, accession: filing.accession, standard, currency,
        revenue: null, netIncome: null, eps: null, assets: null, liabilities: null, equity: null, sharesOutstanding: null
    };
    for (const field of fields) {
        if (durations.has(field) && !periodStart) continue;
        const unit = field === 'eps' ? currency + '/shares' : field === 'sharesOutstanding' ? 'shares' : currency;
        for (const concept of annualConcepts[field]) {
            const matching = usable.filter(fact => fact.concept === concept && fact.unit === unit
                && (fact.standard === standard || (field === 'sharesOutstanding' && fact.standard === 'dei'))
                && (durations.has(field) ? fact.context.start === periodStart : fact.context.instant));
            const values = new Set(matching.map(fact => fact.value));
            if (values.size !== 1) continue;
            report[field] = matching[0].value;
            break;
        }
    }
    if (report.assets === null && report.liabilities !== null && report.equity !== null) {
        function assetSubtotal(concept: string) {
            const amounts = new Set(usable.filter(fact => fact.concept === concept && fact.unit === currency
                && fact.standard === standard && fact.context.instant).map(fact => fact.value));
            return amounts.size === 1 ? [...amounts][0] : null;
        }
        const current = assetSubtotal('CurrentAssets');
        const noncurrent = assetSubtotal('NoncurrentAssets');
        if (current !== null && noncurrent !== null && current >= 0 && noncurrent >= 0
            && Number.isSafeInteger(current + noncurrent) && current + noncurrent === report.liabilities + report.equity) {
            report.assets = current + noncurrent;
            report.derivedAssets = true;
        }
    }
    return fields.some(field => field !== 'sharesOutstanding' && report[field] !== null) ? report : null;
}

const fileNamePattern = /^[a-z0-9][a-z0-9_.-]*\.xml$/i;
const instancePattern = /_(?:htm|html)\.xml$/i;
const maxXbrlBytes = 64 * 1024 * 1024;

async function marksNonAnnual20F(response: Response) {
    const reader = response.body?.getReader();
    if (!reader) return false;
    const decoder = new TextDecoder();
    let prefix = '';
    try {
        while (prefix.length < 256_000) {
            const { value, done } = await reader.read();
            if (done) break;
            prefix += decoder.decode(value, { stream: true });
        }
    } finally {
        await reader.cancel();
    }
    const cover = prefix.replace(/<!--[^]*?-->/g, ' ').replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ').replace(/&#(?:9745|9746|x2611|x2612);/gi, '☒')
        .replace(/\s+/g, ' ');
    return /[☒☑]\s*(?:SHELL COMPANY REPORT|REGISTRATION STATEMENT)\s+PURSUANT\b/i.test(cover)
        && !/[☒☑]\s*(?:ANNUAL REPORT|TRANSITION REPORT)\s+PURSUANT\b/i.test(cover);
}

export async function readAnnualArchive(
    cik: number, filings: AnnualFiling[], headers: Record<string, string>, transport: typeof fetch,
    delay: (ms: number) => Promise<void>
): Promise<{ report: AnnualReport | null; reason?: string; nonAnnual?: boolean }> {
    let reason = 'No extracted XBRL instance in the latest annual filing.';
    let nonAnnual = 0;
    const get = async (url: string, accept: string) => {
        await delay(150);
        try {
            return await fetchWithRetry(url, { ...headers, Accept: accept }, transport, delay);
        } catch (error) {
            if (error instanceof Error && error.message.includes('HTTP 404')) return null;
            throw error;
        }
    };
    for (const filing of filings) {
        if (!/^\d{10}-\d{2}-\d{6}$/.test(filing.accession)) continue;
        const root = `https://www.sec.gov/Archives/edgar/data/${cik}/${filing.accession.replaceAll('-', '')}/`;
        const index = await get(root + 'index.json', 'application/json');
        if (!index) continue;
        const directory = await index.json() as { directory?: { item?: { name?: unknown }[] } };
        const xmlFiles = (directory.directory?.item ?? []).flatMap(item =>
            typeof item.name === 'string' && fileNamePattern.test(item.name) ? [item.name] : []);
        const expected = filing.primaryDocument?.replace(/\.(htm|html)$/i, '_$1.xml');
        const extracted = xmlFiles.filter(file => file === expected || instancePattern.test(file));
        const candidates = extracted.length ? extracted : xmlFiles.filter(file => !/_(cal|def|lab|pre|ref)\.xml$/i.test(file)
            && file.toLowerCase() !== 'filingsummary.xml' && !/^r\d+\.xml$/i.test(file));
        candidates.sort((a, b) => Number(b === expected) - Number(a === expected));
        for (const file of candidates) {
            const response = await get(root + file, 'application/xml,text/xml,*/*');
            if (!response) continue;
            if (Number(response.headers.get('Content-Length')) > maxXbrlBytes) {
                await response.body?.cancel();
                reason = 'The extracted XBRL instance exceeds the import size limit.';
                continue;
            }
            const xml = await response.text();
            if (Buffer.byteLength(xml) > maxXbrlBytes) {
                reason = 'The extracted XBRL instance exceeds the import size limit.';
                continue;
            }
            try {
                const report = parseAnnualInstance(xml, filing, cik);
                if (report) return { report };
                reason = 'The extracted XBRL has no supported consolidated facts for the latest annual period.';
            } catch {
                reason = 'The latest annual filing has an unreadable extracted XBRL instance.';
            }
        }
        if (!candidates.length && /^20-F(?:\/A)?$/.test(filing.form ?? '')
            && filing.primaryDocument && /^[a-z0-9][a-z0-9_.-]*\.html?$/i.test(filing.primaryDocument)) {
            const cover = await get(root + filing.primaryDocument, 'text/html');
            if (cover && await marksNonAnnual20F(cover)) nonAnnual++;
        }
    }
    return nonAnnual > 0 && nonAnnual === filings.length
        ? { report: null, nonAnnual: true }
        : { report: null, reason };
}
