import { expect, seedWolfiehood, signIn, test } from './fixtures';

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
    async function publish(description: string, stockIds: number[]) {
        const created = await page.request.post('/api/lists', { data: { description,
            items: stockIds.map((stockId, position) => ({ stockId, rating: 'BUY', position })) } });
        expect(created.status()).toBe(201);
        const { id } = await created.json() as { id: number };
        expect((await page.request.post(`/api/lists/${id}/publish`)).status()).toBe(200);
        return id;
    }
    const market = 1;
    await signIn(page.request, 'Zulu Metrics');
    const zulu = await publish('Zulu recommendation', [1, 2, 3]);
    await signIn(page.request, 'Alpha Metrics');
    const alpha = await publish('Alpha recommendation', [1, 2]);
    expect((await page.request.put(`/api/lists/${market}/like`)).ok()).toBe(true);
    expect((await page.request.put(`/api/lists/${alpha}/like`)).ok()).toBe(true);
    for (const id of [market, zulu, market]) {
        expect((await page.request.post(`/api/lists/${id}/comments`, { data: { body: 'A counted comment' } })).status()).toBe(201);
    }
    await seedWolfiehood(`UPDATE lists SET published_at = CASE id
        WHEN $1 THEN '2026-11-28'::timestamptz WHEN $2 THEN '2026-11-29'::timestamptz ELSE '2026-11-30'::timestamptz END
        WHERE id IN ($1,$2,$3)`, [market, zulu, alpha]);
    await seedWolfiehood('INSERT INTO list_likes (list_id, user_id) SELECT $1, id FROM users WHERE username=$2',
        [alpha, 'Zulu Metrics']);

    // Use the real API with a smaller page size so the browser's Next button crosses a sort boundary.
    await page.route('**/api/lists?*', route => {
        const url = new URL(route.request().url());
        url.searchParams.set('pageSize', '2');
        return route.continue({ url: url.toString() });
    });
    await page.goto('/lists?published=true');
    const sort = page.getByRole('combobox', { name: 'Sort by' });
    const cards = page.locator('.list-card');
    const next = page.getByRole('button', { name: 'Next' });
    const ascending = {
        likes: [zulu, market, alpha],
        comments: [alpha, zulu, market],
        owner: [alpha, market, zulu],
        date: [market, zulu, alpha],
        stockCount: [market, alpha, zulu]
    };
    for (const [key, ids] of Object.entries(ascending)) {
        for (const direction of ['asc', 'desc']) {
            await test.step(`${key}:${direction}`, async () => {
                const order = direction === 'asc' ? ids : [...ids].reverse();
                await sort.selectOption(`${key}:${direction}`);
                await expect(page.getByText('Page 1 of 2 · 3 results')).toBeVisible();
                await expect(cards).toHaveCount(2);
                await expect(cards.nth(0).getByRole('heading').getByRole('link')).toHaveAttribute('href', `/lists/${order[0]}`);
                await expect(cards.nth(1).getByRole('heading').getByRole('link')).toHaveAttribute('href', `/lists/${order[1]}`);
                await next.click();
                await expect(page.getByText('Page 2 of 2 · 3 results')).toBeVisible();
                await expect(cards).toHaveCount(1);
                await expect(cards.getByRole('heading').getByRole('link')).toHaveAttribute('href', `/lists/${order[2]}`);
                await expect(next).toBeDisabled();
            });
        }
    }
    await page.getByRole('button', { name: 'Clear' }).click();
    await expect(cards).toHaveCount(1);
    await expect(cards).toContainText('Alpha recommendation');
});
