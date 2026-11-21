import { expect, test } from '@playwright/test';

test('enters Markets as a guest and keeps navigation in step with browser history', async ({ page }) => {
    await page.goto('/');

    const main = page.getByRole('main');
    const header = page.getByRole('banner');
    const navigation = page.getByRole('navigation', { name: 'Main navigation' });
    const markets = navigation.getByRole('link', { name: 'Markets' });
    const lists = navigation.getByRole('link', { name: 'Lists' });
    await expect(main.getByRole('heading', { name: 'Wolfiehood' })).toBeVisible();
    await expect(navigation.getByRole('link', { name: 'Portfolio' })).toHaveCount(0);

    await main.getByRole('link', { name: 'Continue as Guest' }).click();
    await expect(page).toHaveURL(/\/markets$/);
    await expect(markets).toHaveAttribute('aria-current', 'page');
    await expect(main.getByRole('heading', { name: 'Markets' })).toBeVisible();

    await lists.click();
    await expect(page).toHaveURL(/\/lists$/);
    await expect(lists).toHaveAttribute('aria-current', 'page');
    await expect(main.getByRole('heading', { name: 'Recommendation Lists' })).toBeVisible();
    await page.goBack();
    await expect(markets).toHaveAttribute('aria-current', 'page');
    await page.goForward();
    await expect(lists).toHaveAttribute('aria-current', 'page');

    await header.getByRole('link', { name: 'Wolfiehood home' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(main.getByRole('heading', { name: 'Wolfiehood' })).toBeVisible();
});

for (const { path, title, section } of [
    { path: '/stocks/AAPL', title: 'AAPL', section: 'Markets' },
    { path: '/lists/12', title: 'Recommendation List', section: 'Lists' },
    { path: '/investors/21', title: 'Investor Profile', section: 'Investors' }
]) {
    test(`reopens the ${section} deep link on reload (${path})`, async ({ page }) => {
        await page.goto(path);
        await page.reload();
        await expect(page.getByRole('main').getByRole('heading', { name: title, exact: true })).toBeVisible();
        await expect(page.getByRole('navigation').getByRole('link', { name: section }))
            .toHaveAttribute('aria-current', 'location');
    });
}

test('keeps guest account actions reachable by keyboard and on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto('/markets');
    expect(await page.locator('body').evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(360);

    const header = page.getByRole('banner');
    const account = header.getByText('Account', { exact: true });
    const login = header.getByRole('link', { name: 'Log In' });
    await account.focus();
    await page.keyboard.press('Enter');
    await expect(login).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(login).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(login).toBeHidden();
    await expect(account).toBeFocused();

    await account.click();
    await header.getByRole('link', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/register$/);
    await expect(page.getByRole('main').getByRole('heading', { name: 'Create Account' })).toBeVisible();
    await expect(login).toBeHidden();
});

test('redirects guest-only attempts at protected pages and recovers from unknown routes', async ({ page }) => {
    for (const path of ['/portfolio', '/account/edit']) {
        await page.goto(path);
        await expect(page).toHaveURL(/\/login$/);
        await expect(page.getByRole('main').getByRole('heading', { name: 'Log In' })).toBeVisible();
    }

    await page.goto('/missing');
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await page.getByRole('link', { name: 'Go to Wolfiehood' }).click();
    await expect(page).toHaveURL(/\/$/);
});
