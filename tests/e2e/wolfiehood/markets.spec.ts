import { expect, test } from './fixtures';

test('shows the market close, index performance, movers and stock search', async ({ page }) => {
    await page.goto('/markets');
    await expect(page.getByText('Closing data as of', { exact: false })).toContainText('2026-11-27');
    await expect(page.getByText('equal-weight average').first()).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Sectors' })).toBeVisible();
    const sectors = page.getByRole('table', { name: 'Sectors' });
    await expect(sectors.getByRole('columnheader', { name: 'Stocks' })).toBeVisible();
    await expect(sectors.getByRole('row', { name: /Technology/ }).getByRole('cell').first()).toHaveText('28');
    await expect(page.getByRole('heading', { name: 'S&P 500 Gainers' }).locator('..')).toContainText('AAPL');
    await expect(page.getByRole('heading', { name: 'S&P 500 Losers' }).locator('..')).toContainText('MSFT');
    const active = page.getByRole('table', { name: 'Most Active' });
    await expect(active.locator('tbody tr')).toHaveCount(5);
    const first = active.locator('tbody tr').first();
    await expect(first.getByRole('link')).toHaveText('T26');
    await expect(first.getByRole('cell')).toHaveText(['$300.00', '0.00%', '30,000']);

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
