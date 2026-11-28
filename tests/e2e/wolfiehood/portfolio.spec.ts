import { expect, signIn, test } from './fixtures';

test('fills buys and sells at the imported close, then resets only on confirmation', async ({ page }) => {
    await signIn(page.request);
    await page.goto('/stocks/AAPL');
    await page.getByRole('button', { name: 'Trade', exact: true }).click();
    await page.getByLabel('Shares', { exact: true }).fill('10');
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page.getByText('Order filled at $110.00.')).toBeVisible();
    await page.getByRole('link', { name: 'Portfolio' }).click();
    await expect(page.getByText('Cash', { exact: true }).locator('..')).toContainText('$98,900.00');
    const holding = page.getByRole('heading', { name: 'Holdings' }).locator('..').getByRole('row').last();
    await expect(holding).toContainText('AAPL');
    await expect(holding.getByRole('cell', { name: '+10.00%', exact: true })).toHaveCSS('color', 'rgb(23, 107, 67)');
    await expect(holding.getByRole('cell', { name: '$0.00', exact: true })).not.toHaveClass(/change-(positive|negative)/);
    await page.getByRole('button', { name: 'Sell', exact: true }).click();
    await expect(page.getByLabel('Order side')).toHaveValue('SELL');
    await page.getByLabel('Shares', { exact: true }).fill('4');
    await page.getByRole('button', { name: 'Place Order' }).click();
    await expect(page.getByText('Cash', { exact: true }).locator('..')).toContainText('$99,340.00');
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Trade History' }).locator('..').getByRole('row')).toHaveCount(3);

    await page.getByRole('button', { name: 'Start Over' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('Cash', { exact: true }).locator('..')).toContainText('$99,340.00');
    await page.getByRole('button', { name: 'Start Over' }).click();
    await page.getByRole('button', { name: 'Confirm Reset' }).click();
    await expect(page.getByText('You do not own any stocks yet.')).toBeVisible();
    await expect(page.getByText('No trades yet.')).toBeVisible();
    await expect(page.getByText('Cash', { exact: true }).locator('..')).toContainText('$100,000.00');
});

test('does not reuse a previous balance when reopening the order dialog', async ({ page }) => {
    await signIn(page.request);
    let holdReads = false;
    let delayedReads = 0;
    let resume = () => {};
    const paused = new Promise<void>(resolve => { resume = resolve; });
    await page.route('**/api/portfolio', async route => {
        if (holdReads) {
            delayedReads++;
            await paused;
        }
        await route.continue();
    });
    try {
        await page.goto('/stocks/AAPL');
        const trade = page.getByRole('button', { name: 'Trade', exact: true });
        await trade.click();
        await expect(page.getByText('Available cash $100,000.00', { exact: false })).toBeVisible();
        await page.getByLabel('Shares', { exact: true }).fill('1');
        await page.getByRole('button', { name: 'Place Order' }).click();
        await expect(page.getByText('Order filled at $110.00.')).toBeVisible();
        holdReads = true;
        await trade.click();
        await expect.poll(() => delayedReads).toBeGreaterThan(0);
        await expect(page.getByText('Available cash $100,000.00', { exact: false })).toBeHidden({ timeout: 1500 });
        resume();
        await expect(page.getByText('Available cash $99,890.00', { exact: false })).toBeVisible();
    } finally {
        resume();
    }
});
