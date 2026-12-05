import { expect, it } from 'vitest';
import { annualFilings, selectAnnualReport } from '../../src/wolfiehood/data/annualReports';

const filing = { end: '2025-12-31', filed: '2026-03-20', accession: 'annual' };
const fact = (start: string, val: number, extra = {}) => ({ start, end: filing.end, filed: filing.filed,
    accn: filing.accession, form: '10-K', val, ...extra });

it('keeps an IFRS report in EUR without mixing USD or quarterly facts', () => {
    const result = selectAnnualReport({ facts: { 'ifrs-full': {
        Revenue: { units: { EUR: [fact('2025-01-01', 100), fact('2025-10-01', 99)], USD: [fact('2025-01-01', 900)] } },
        ProfitLoss: { units: { EUR: [fact('2025-01-01', -5)] } },
        BasicEarningsLossPerShare: { units: { 'EUR/shares': [fact('2025-01-01', -0.5)] } },
        Assets: { units: { EUR: [{ end: filing.end, filed: filing.filed, accn: 'annual', val: 200 }] } }
    } } }, [filing], '2026-11-15');
    expect(result).toMatchObject({ currency: 'EUR', standard: 'ifrs-full', revenue: 100, netIncome: -5, eps: -0.5,
        assets: 200, periodStart: '2025-01-01', fiscalEnd: '2025-12-31', accession: 'annual' });
});

it('imports the actual first short annual period and rejects other filings and quarters', () => {
    const result = selectAnnualReport({ facts: { 'us-gaap': {
        NetIncomeLoss: { units: { USD: [fact('2025-10-22', -10), fact('2025-12-01', -3),
            fact('2025-01-01', 999, { accn: 'quarter', form: '10-Q' })] } }
    } } }, [filing], '2026-11-15');
    expect(result).toMatchObject({ periodStart: '2025-10-22', netIncome: -10, currency: 'USD' });
});

it('does not use a late-filed report, an unmatched accession, or substitute a quarterly filing', () => {
    expect(annualFilings({ form: ['10-K','10-Q','20-F'], reportDate: ['2025-12-31','2026-06-30','2026-03-31'],
        filingDate: ['2026-03-20','2026-08-01','2026-12-01'], accessionNumber: ['annual','quarter','late'] }, '2026-11-15'))
        .toEqual([{ ...filing, form: '10-K' }]);
    expect(selectAnnualReport({ facts: { 'us-gaap': { NetIncomeLoss: { units: { USD: [
        fact('2025-01-01', 99, { accn: 'other' }), fact('2025-01-01', 88, { filed: '2026-12-01' })
    ] } } } } }, [filing], '2026-11-15')).toBeNull();
});
