import { expect, it } from 'vitest';
import { parseAnnualInstance } from '../../src/wolfiehood/data/annualXbrl';

const filing = { end: '2025-12-31', filed: '2026-03-20', accession: '0000000777-26-000001' };
const instance = `<?xml version="1.0" encoding="UTF-8"?>
<xbrl xmlns="http://www.xbrl.org/2003/instance"
    xmlns:fin="https://xbrl.ifrs.org/taxonomy/2025-03-27/ifrs-full"
    xmlns:dei="http://xbrl.sec.gov/dei/2025"
    xmlns:currency="http://www.xbrl.org/2003/iso4217"
    xmlns:xbrli="http://www.xbrl.org/2003/instance">
    <context id="annual"><entity><identifier scheme="http://www.sec.gov/CIK">0000000777</identifier></entity>
        <period><startDate>2025-01-01</startDate><endDate>2025-12-31</endDate></period></context>
    <context id="quarter"><entity><identifier scheme="http://www.sec.gov/CIK">0000000777</identifier></entity>
        <period><startDate>2025-10-01</startDate><endDate>2025-12-31</endDate></period></context>
    <context id="segment"><entity><identifier scheme="http://www.sec.gov/CIK">0000000777</identifier>
        <segment/></entity><period><startDate>2025-01-01</startDate><endDate>2025-12-31</endDate></period></context>
    <context id="close"><entity><identifier scheme="http://www.sec.gov/CIK">0000000777</identifier></entity>
        <period><instant>2025-12-31</instant></period></context>
    <unit id="eur"><measure>currency:EUR</measure></unit>
    <unit id="usd"><measure>currency:USD</measure></unit>
    <unit id="eps"><divide><unitNumerator><measure>currency:EUR</measure></unitNumerator>
        <unitDenominator><measure>xbrli:shares</measure></unitDenominator></divide></unit>
    <dei:DocumentPeriodEndDate contextRef="annual">2025-12-31</dei:DocumentPeriodEndDate>
    <fin:Revenue contextRef="segment" unitRef="eur">777</fin:Revenue>
    <fin:Revenue contextRef="quarter" unitRef="eur">20</fin:Revenue>
    <fin:Revenue contextRef="annual" unitRef="eur">150</fin:Revenue>
    <fin:Revenue contextRef="annual" unitRef="usd">160</fin:Revenue>
    <fin:ProfitLoss contextRef="annual" unitRef="eur">-5</fin:ProfitLoss>
    <fin:BasicEarningsLossPerShare contextRef="annual" unitRef="eps">-0.25</fin:BasicEarningsLossPerShare>
    <fin:Assets contextRef="close" unitRef="eur">500</fin:Assets>
    <fin:Liabilities contextRef="close" unitRef="usd">300</fin:Liabilities>
    <fin:Equity contextRef="close" unitRef="eur">100</fin:Equity>
</xbrl>`;

it('selects consolidated annual facts with one currency and the matching balance sheet date', () => {
    expect(parseAnnualInstance(instance, filing, 777)).toEqual({
        fiscalEnd: filing.end, periodStart: '2025-01-01', filedAt: filing.filed, accession: filing.accession,
        standard: 'ifrs-full', currency: 'EUR', revenue: 150, netIncome: -5, eps: -0.25,
        assets: 500, liabilities: null, equity: 100, sharesOutstanding: null
    });
    expect(parseAnnualInstance(instance, filing, 778)).toBeNull();
    expect(parseAnnualInstance(instance, { ...filing, end: '2026-01-01' }, 777)).toBeNull();
});

it('preserves reported zeros and leaves conflicting values absent', () => {
    const xml = instance.replace('>100</fin:Equity>', '>0</fin:Equity>').replace('</xbrl>',
        '<fin:ProfitLoss contextRef="annual" unitRef="eur">99</fin:ProfitLoss></xbrl>');
    expect(parseAnnualInstance(xml, filing, 777)).toMatchObject({ netIncome: null, equity: 0 });
});

it('derives a missing total only when the asset subtotals and balance-sheet totals agree', () => {
    const xml = instance.replace('<fin:Assets contextRef="close" unitRef="eur">500</fin:Assets>', `
        <fin:CurrentAssets contextRef="close" unitRef="eur">300</fin:CurrentAssets>
        <fin:NoncurrentAssets contextRef="close" unitRef="eur">200</fin:NoncurrentAssets>`)
        .replace('unitRef="usd">300</fin:Liabilities>', 'unitRef="eur">400</fin:Liabilities>');
    expect(parseAnnualInstance(xml, filing, 777)).toMatchObject({ assets: 500, derivedAssets: true });
    expect(parseAnnualInstance(xml.replace('>400</fin:Liabilities>', '>410</fin:Liabilities>'), filing, 777))
        .toMatchObject({ assets: null });
});
