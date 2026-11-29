import { expect, test } from './fixtures';

test('looks up a stock by symbol and explains missing history and fundamentals', async ({ page }) => {
    await page.goto('/stocks/aapl');
    await expect(page.getByRole('heading', { name: 'Apple', exact: true })).toBeVisible();
    await expect(page.getByText('Latest close', { exact: true }).locator('..')).toContainText('$110.00');
    await expect(page.getByText('+10.00%', { exact: true })).toHaveCount(2);
    await expect(page.getByText('$10,000.00', { exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'View published lists for AAPL' })).toHaveAttribute('href', '/lists?symbol=AAPL&published=true');
    await page.goto('/stocks/QQQ');
    await expect(page.getByText('No annual fundamentals available.')).toBeVisible();
    await expect(page.getByText('Some periods have insufficient price history.')).toBeVisible();
    await page.goto('/stocks/ZZZZZ');
    await expect(page.getByRole('alert')).toHaveText('Stock not found.');
});
