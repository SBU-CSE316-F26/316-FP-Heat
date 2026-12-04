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
    await expect(page.getByRole('button', { name: 'Create Account' })).toBeDisabled();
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

test('validates credentials consistently and applies password changes only when confirmed', async ({ page }) => {
    const registration = await page.request.post('/api/auth/register', { data: {
        email, username: 'Original Name', password, passwordConfirmation: password
    } });
    expect(registration.status()).toBe(201);
    const duplicate = await page.request.post('/api/auth/register', { data: {
        email: email.toUpperCase(), username: 'Other Name', password, passwordConfirmation: password
    } });
    expect(duplicate.status()).toBe(409);
    const incorrect = await page.request.post('/api/auth/login', { data: { email, password: 'Incorrect' } });
    const unknown = await page.request.post('/api/auth/login', { data: { email: 'unknown@example.test', password: 'Incorrect' } });
    expect(incorrect.status()).toBe(401);
    expect(await incorrect.json()).toEqual(await unknown.json());
    await page.request.post('/api/auth/login', { data: { email, password } });

    await page.goto('/account/edit');
    await page.getByLabel('Username').fill('Discarded Name');
    await page.getByRole('link', { name: 'Cancel' }).click();
    await expect(page.locator('summary')).toContainText('Original Name');
    await page.goto('/account/edit');
    await page.getByLabel('Current password', { exact: true }).fill('Incorrect');
    await page.getByLabel('New password', { exact: true }).fill('revised-password');
    await page.getByLabel('Confirm new password', { exact: true }).fill('revised-password');
    await page.getByRole('button', { name: 'Complete' }).click();
    await expect(page.getByRole('alert')).toHaveText('Current password is incorrect.');
    await page.getByLabel('Current password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Complete' }).click();
    await expect(page).toHaveURL(/\/portfolio$/);
    await page.locator('summary').click();
    await page.getByRole('button', { name: 'Log Out' }).click();
    await expect(page.getByRole('heading', { name: 'Wolfiehood' })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/\/login$/);
    expect((await page.request.post('/api/auth/login', { data: { email, password } })).status()).toBe(401);
    expect((await page.request.post('/api/auth/login', { data: { email, password: 'revised-password' } })).status()).toBe(200);
});

test('validates beside each field and disables submission until the account input is valid', async ({ page }) => {
    await page.goto('/register');
    const submit = page.getByRole('button', { name: 'Create Account' });
    await expect(submit).toBeDisabled();
    await page.getByLabel('Email').fill('invalid');
    await expect(page.locator('#email-error')).toHaveText('Enter a valid email address.');
    await page.getByLabel('Email').fill('validation@example.test');
    await page.getByLabel('Username').fill('   ');
    await expect(page.locator('#username-error')).toBeVisible();
    await page.getByLabel('Username').fill('Validated User');
    await page.getByLabel('Password', { exact: true }).fill('long-password');
    await page.getByLabel('Confirm password', { exact: true }).fill('mismatch');
    await expect(page.locator('#passwordConfirmation-error')).toHaveText('Passwords must match.');
    await expect(submit).toBeDisabled();
    await page.getByLabel('Confirm password', { exact: true }).fill('long-password');
    await page.getByLabel('Avatar', { exact: true }).setInputFiles({
        name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('bad file')
    });
    await expect(page.locator('#avatar-error')).toBeVisible();
    await expect(submit).toBeDisabled();
    await page.getByLabel('Avatar', { exact: true }).setInputFiles([]);
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(page).toHaveURL(/\/login$/);
});

test('keeps server avatar and duplicate email errors beside their fields', async ({ page }) => {
    const data = { email: 'existing@example.test', username: 'Existing', password, passwordConfirmation: password };
    expect((await page.request.post('/api/auth/register', { data })).status()).toBe(201);
    await page.goto('/register');
    await page.getByLabel('Email').fill(data.email);
    await page.getByLabel('Username').fill('Another user');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByLabel('Confirm password', { exact: true }).fill(password);
    await page.getByLabel('Avatar', { exact: true }).setInputFiles({
        name: 'fake.png', mimeType: 'image/png', buffer: Buffer.from('This is not a PNG signature')
    });
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('#avatar-error')).toContainText('Choose a PNG');
    await expect(page.getByLabel('Avatar', { exact: true })).toHaveAttribute('aria-invalid', 'true');
    await page.getByLabel('Avatar', { exact: true }).setInputFiles([]);
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('#email-error')).toHaveText('Email address is already registered.');
    await page.getByLabel('Email').fill('fresh@example.test');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/login$/);
});

test('disables account updates for invalid local fields but lets the server check the current password', async ({ page }) => {
    await page.request.post('/api/auth/register', { data: { email, username: 'Original', password, passwordConfirmation: password } });
    await page.request.post('/api/auth/login', { data: { email, password } });
    await page.goto('/account/edit');
    const complete = page.getByRole('button', { name: 'Complete' });
    await page.getByLabel('Username').fill('   ');
    await expect(complete).toBeDisabled();
    await expect(page.locator('#username-error')).toBeVisible();
    await page.getByLabel('Username').fill('Valid name');
    await page.getByLabel('New password', { exact: true }).fill('short');
    await page.getByLabel('Confirm new password', { exact: true }).fill('short');
    await expect(complete).toBeDisabled();
    await expect(page.locator('#newPassword-error')).toBeVisible();
    await page.getByLabel('New password', { exact: true }).fill('😀'.repeat(19));
    await page.getByLabel('Confirm new password', { exact: true }).fill('😀'.repeat(19));
    await expect(complete).toBeDisabled();
    await page.getByLabel('New password', { exact: true }).fill('valid-new-password');
    await page.getByLabel('Confirm new password', { exact: true }).fill('valid-new-password');
    await expect(complete).toBeDisabled();
    await page.getByLabel('Current password', { exact: true }).fill('Incorrect');
    await expect(complete).toBeEnabled();
    await complete.click();
    await expect(page.locator('#currentPassword-error')).toHaveText('Current password is incorrect.');
    await expect(complete).toBeEnabled();
});
