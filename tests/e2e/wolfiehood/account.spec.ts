import { expect, test } from './fixtures';

const email = 'tester@example.test';
const password = 'example123';

test('registers without a session, logs in, persists account changes and logs out', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('main').getByRole('link', { name: 'Create Account' }).click();
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Username').fill('Original Name');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill('different-password');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.getByRole('alert')).toContainText('Passwords must match');
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);

    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Log In' }).click();
    await expect(page).toHaveURL(/\/portfolio$/);
    expect((await page.context().cookies()).find(cookie => cookie.name === 'wolfiehood_session')?.httpOnly).toBe(true);

    await page.getByRole('link', { name: 'Markets' }).click();
    await page.locator('summary').click();
    await page.getByRole('link', { name: 'Edit Account' }).click();
    await expect(page.getByLabel('Email')).toHaveValue(email);
    await expect(page.getByLabel('Email')).not.toBeEditable();
    await page.getByLabel('Username').fill('Updated Name');
    await page.getByLabel('Share Portfolio').uncheck();
    await page.getByRole('button', { name: 'Complete' }).click();
    await expect(page).toHaveURL(/\/markets$/);
    await page.reload();
    await expect(page.locator('summary')).toContainText('Updated Name');
    const response = await page.request.get('/api/auth/me');
    expect(await response.json()).toMatchObject({ sharePortfolio: false, cash: 100000 });

    await page.locator('summary').click();
    await page.getByRole('button', { name: 'Log Out' }).click();
    await expect(page.getByRole('heading', { name: 'Wolfiehood' })).toBeVisible();
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
});

test('reports a failed session check and retries without redirecting to login', async ({ page }) => {
    let fail = true;
    await page.route('**/api/auth/me', route => {
        if (fail) return route.fulfill({ status: 503, json: { error: 'Temporarily unavailable.' } });
        return route.continue();
    });
    await page.goto('/portfolio');
    await expect(page.getByRole('alert')).toContainText('Could not check your session');
    await expect(page).toHaveURL(/\/portfolio$/);
    fail = false;
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect(page).toHaveURL(/\/login$/);
});
