import { expect, test } from './fixtures';

test('renders quote, research statistics, returns, fundamentals and ratings from the stock fixture', async ({ page }) => {
    await page.goto('/stocks/aapl');
    const expected = {
        Apple: { 'Latest close': '$110.00', 'Day change': '+10.00%', Volume: '1,000' },
        Statistics: { Open: '$109.50', 'Day high': '$111.00', 'Day low': '$109.00', '52-week high': '$130.00',
            '52-week low': '$50.00', 'Average volume': '2,000', 'Market cap': '$110,000.00', 'P/E ratio': '22' },
        'Price Returns': { '1D': '+10.00%', '1W': '+25.00%', '1M': '+37.50%', '3M': '-12.00%',
            '6M': '+100.00%', YTD: '0.00%', '1Y': '+120.00%' },
        'Annual Fundamentals': { 'Fiscal year': '2025', Revenue: '$10,000.00', 'Net income': '$1,000.00',
            EPS: '$5.00', Assets: '$20,000.00', Liabilities: '$7,000.00', Equity: '$13,000.00' },
        'Investor Ratings': { 'Strong Buy': '0', Buy: '1', Hold: '0', Sell: '0', 'Strong Sell': '0',
            'Average target': '$120.00' }
    };
    for (const [heading, figures] of Object.entries(expected)) {
        const section = page.getByRole('heading', { name: heading, exact: true }).locator('..');
        for (const [label, value] of Object.entries(figures)) {
            const figure = section.getByText(label, { exact: true }).locator('..');
            await expect(figure.locator('dd'), label).toHaveText(value);
        }
    }
    await expect(page.getByRole('link', { name: 'View published lists for AAPL' })).toHaveAttribute('href', '/lists?symbol=AAPL&published=true');
});

test('keeps long market cap values inside their statistics column', async ({ page }) => {
    await page.route('**/api/stocks/by-symbol/AAPL', async route => {
        const response = await route.fetch();
        const data = await response.json();
        data.statistics.marketCap = 29_763_025_740;
        data.statistics.peRatio = 26.283;
        await route.fulfill({ response, json: data });
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto('/stocks/AAPL');
    const statistics = page.getByRole('heading', { name: 'Statistics', exact: true }).locator('..');
    const marketCap = statistics.getByText('Market cap', { exact: true }).locator('../dd');
    await expect(marketCap).toHaveText('$29,763,025,740.00');
    await expect(statistics.getByText('P/E ratio', { exact: true }).locator('../dd')).toHaveText('26.283');
    for (const width of [1280, 375]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(() => marketCap.evaluate(value => {
            const range = document.createRange();
            range.selectNodeContents(value);
            const column = value.getBoundingClientRect();
            return Array.from(range.getClientRects()).every(rect => rect.right <= column.right + 0.5);
        }), { message: `Market cap fits at width ${width}` }).toBe(true);
    }
});

test('explains missing history, fundamentals and stocks', async ({ page }) => {
    await page.goto('/stocks/QQQ');
    await expect(page.getByText('No annual fundamentals available.')).toBeVisible();
    await expect(page.getByText('Some periods have insufficient price history.')).toBeVisible();
    await page.goto('/stocks/ZZZZZ');
    await expect(page.getByRole('alert')).toHaveText('Stock not found.');
});

test('shows the reporting currency and short fiscal period without labeling foreign values as dollars', async ({ page }) => {
    await page.route('**/api/stocks/by-symbol/AAPL', async route => {
        const response = await route.fetch();
        const data = await response.json();
        data.fundamentals = { ...data.fundamentals, currency: 'EUR', fiscalEnd: '2025-12-31', periodStart: '2025-10-22', filedAt: '2026-03-20' };
        data.statistics.peRatio = null;
        await route.fulfill({ response, json: data });
    });
    await page.goto('/stocks/AAPL');
    const annual = page.getByRole('heading', { name: 'Annual Fundamentals' }).locator('..');
    await expect(annual).toContainText('Reporting currency: EUR');
    await expect(annual).toContainText('Period beginning 2025-10-22');
    await expect(annual).toContainText(/EUR\s+10,000\.00/);
    await expect(annual).not.toContainText('$10,000.00');
    await expect(annual).toContainText('report and stock quote use different currencies');
});
