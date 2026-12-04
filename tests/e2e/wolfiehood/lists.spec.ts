import { expect, signIn, test } from './fixtures';

test('guests find published recommendations and cannot see private drafts', async ({ page }) => {
    await page.goto('/lists');
    await expect(page.getByText('Public technology picks')).toBeVisible();
    await expect(page.getByText('Private investment notes')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Create List' })).toHaveCount(0);
    expect((await page.request.get('/api/lists/2')).status()).toBe(404);
    expect((await page.request.post('/api/lists', { data: {} })).status()).toBe(401);

    await page.getByLabel('Owner username').fill('analyst');
    await page.getByLabel('Contains symbol').fill('MSFT');
    await page.getByLabel('Contains symbol').press('Enter');
    await expect(page.getByText('No recommendation lists found.')).toBeVisible();
    await page.getByLabel('Contains symbol').fill('aapl');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await expect(page.getByText('Public technology picks')).toBeVisible();
    await page.getByRole('heading', { level: 3 }).getByRole('link').click();
    await expect(page.getByRole('link', { name: 'AAPL' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Copy List' })).toHaveCount(0);
});

test('copies a published list into a private draft and deletes only an owned list', async ({ page }) => {
    await signIn(page.request, 'List Owner');
    await page.goto('/lists');
    await expect(page.getByText('No recommendation lists found.')).toBeVisible();
    await page.getByRole('button', { name: 'Create List' }).click();
    await expect(page.getByRole('heading', { name: 'Draft', exact: true })).toBeVisible();
    await page.goto('/lists/1');
    await expect(page.getByRole('button', { name: 'Delete List' })).toHaveCount(0);
    expect((await page.request.delete('/api/lists/1')).status()).toBe(403);

    await page.getByRole('button', { name: 'Copy List' }).click();
    await expect(page.getByRole('heading', { name: 'Draft', exact: true })).toBeVisible();
    await page.getByRole('dialog', { name: 'Edit List' }).getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('link', { name: 'AAPL' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete List' }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('link', { name: 'AAPL' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete List' }).click();
    await page.getByRole('button', { name: 'Confirm Delete' }).click();
    await expect(page).toHaveURL(/\/lists$/);
    expect((await page.request.get('/api/lists/1')).status()).toBe(200);
});

test('sorts and pages recommendation lists by metrics and restores the signed-in default on Clear', async ({ page }) => {
    await signIn(page.request, 'Metrics Author');
    const create = await page.request.post('/api/lists', { data: { description: 'One recommendation',
        items: [{ stockId: 2, rating: 'BUY', position: 0 }] } });
    const { id } = await create.json();
    await page.request.post(`/api/lists/${id}/publish`);
    await page.request.put(`/api/lists/${id}/like`);
    await page.request.post(`/api/lists/${id}/comments`, { data: { body: 'A counted comment' } });

    await page.goto('/lists?published=true');
    const sort = page.getByRole('combobox', { name: 'Sort by' });
    for (const key of ['likes', 'comments', 'owner', 'date', 'stockCount']) {
        for (const order of ['asc', 'desc']) {
            await sort.selectOption(`${key}:${order}`);
            const first = await page.request.get(`/api/lists?published=true&sort=${key}&order=${order}&pageSize=1&page=1`);
            const second = await page.request.get(`/api/lists?published=true&sort=${key}&order=${order}&pageSize=1&page=2`);
            const { items: [a], total } = await first.json();
            const { items: [b] } = await second.json();
            expect(total).toBe(2);
            expect(a.id).not.toBe(b.id);
            if (key === 'likes' || key === 'comments') expect(order === 'desc' ? a.id : b.id).toBe(id);
            await expect(page.locator('.list-card').first()).toContainText(a.description);
        }
    }
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(page.locator('.list-card')).toHaveCount(1);
    await expect(page.locator('.list-card').first()).toContainText('One recommendation');
});
