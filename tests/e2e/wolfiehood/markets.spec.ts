import { expect, test } from './fixtures';

test('shows the market close, index performance, movers and stock search', async ({ page }) => {
    await page.goto('/markets');
    await expect(page.getByText('Closing data as of', { exact: false })).toContainText('2026-11-27');
    await expect(page.getByText('equal-weight average').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sectors' })).toBeVisible();
    const sectors = page.getByRole('table', { name: 'Sectors' });
    await expect(sectors.getByRole('columnheader', { name: 'Stocks' })).toBeVisible();
    await expect(sectors.getByRole('row', { name: /Technology/ }).getByRole('cell').first()).toHaveText('28');
    const gainers = page.getByRole('heading', { name: 'S&P 500 Gainers' }).locator('..');
    const losers = page.getByRole('heading', { name: 'S&P 500 Losers' }).locator('..');
    await expect(gainers).toContainText('AAPL');
    await expect(gainers.getByText('+10.00%', { exact: true })).toHaveClass('change-positive');
    await expect(losers).toContainText('MSFT');
    await expect(losers.getByText('-5.00%', { exact: true })).toHaveClass('change-negative');
    const active = page.getByRole('table', { name: 'Most Active' });
    await expect(active.locator('tbody tr')).toHaveCount(5);
    const first = active.locator('tbody tr').first();
    await expect(first.getByRole('link')).toHaveText('T26');
    await expect(first.getByRole('cell')).toHaveText(['$300.00', '0.00%', '30,000']);
    await expect(first.getByRole('cell', { name: '0.00%', exact: true })).not.toHaveClass(/change-(positive|negative)/);

    await page.getByRole('button', { name: 'Stock Search' }).click();
    await page.getByLabel('Symbol or company').fill('apple');
    await page.getByLabel('Index').selectOption('SP500');
    await page.getByLabel('Sector').selectOption('Technology');
    await page.getByLabel('Type').selectOption('STOCK');
    await page.getByLabel('Minimum price').fill('106');
    await page.getByLabel('Maximum price').fill('111');
    await page.getByLabel('Maximum price').press('Enter');
    await expect(page.getByRole('row')).toHaveCount(2);
    await expect(page.getByRole('row').last()).toContainText('AAPL');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.getByText('Page 1 of 2 · 30 results')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Page 2 of 2 · 30 results')).toBeVisible();
    await page.getByLabel('Sort by').selectOption('price:desc');
    await expect(page.getByText('Page 1 of 2 · 30 results')).toBeVisible();
    await expect(page.getByRole('row').nth(1)).toContainText('T26');
});

test('restores filtered pagination from the URL and clears unsubmitted input', async ({ page }) => {
    await page.goto('/markets');
    await page.getByRole('button', { name: 'Stock Search' }).click();
    const search = page.getByLabel('Symbol or company');
    await search.fill('unsubmitted');
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect.soft(search).toHaveValue('');
    await search.fill('Test Security');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('Page 1 of 2 · 26 results')).toBeVisible();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Page 2 of 2 · 26 results')).toBeVisible();
    await page.reload();
    await expect(search).toHaveValue('Test Security');
    await expect(page.getByText('Page 2 of 2 · 26 results')).toBeVisible();
    await page.goBack();
    await expect(page.getByText('Page 1 of 2 · 26 results')).toBeVisible();
});

test('sorts all five stock columns in both directions across pages and puts missing prices last', async ({ page }) => {
    await page.goto('/markets?view=search');
    const sort = page.getByRole('combobox', { name: 'Sort by' });
    const mappings = { symbol: 'symbol', name: 'name', price: 'latestPrice', dayChange: 'dayChangePercent', volume: 'volume' } as const;
    for (const name of Object.keys(mappings) as (keyof typeof mappings)[]) {
        for (const order of ['asc', 'desc']) {
            const value = name + ':' + order;
            await sort.selectOption(value);
            await expect(page.getByText('Page 1 of 2 · 30 results')).toBeVisible();
            const first = await page.request.get(`/api/stocks?sort=${name}&order=${order}&page=1`);
            const second = await page.request.get(`/api/stocks?sort=${name}&order=${order}&page=2`);
            const items = [...(await first.json()).items, ...(await second.json()).items] as Record<string, string | number | null>[];
            expect(items.length).toBe(30);
            expect(new Set(items.map(item => item.id)).size).toBe(30);
            const key = mappings[name];
            const compared = [...items].sort((a, b) => {
                const unquoted = Number(a.latestPrice === null) - Number(b.latestPrice === null);
                if (unquoted) return unquoted;
                const x = a[key], y = b[key];
                if (x === null && y !== null) return 1;
                if (y === null && x !== null) return -1;
                const difference = typeof x === 'number' && typeof y === 'number'
                    ? x - y : String(x).toLowerCase().localeCompare(String(y).toLowerCase());
                return (order === 'asc' ? difference : -difference) || String(a.symbol).localeCompare(String(b.symbol));
            });
            expect(items.map(item => item.symbol)).toEqual(compared.map(item => item.symbol));
            await expect(page.getByRole('row').nth(1).getByRole('link')).toHaveText(String(items[0].symbol));
            expect(items.at(-1)).toMatchObject({ symbol: 'NOP', latestPrice: null });
        }
    }
});
