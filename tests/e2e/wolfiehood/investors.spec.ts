import { expect, signIn, test } from './fixtures';

test('ranks the latest opinion per investor and restores prior opinions after deletion', async ({ page }) => {
    await signIn(page.request, 'Opinion Author');
    const item = (stockId: number, rating: string, position: number) => ({ stockId, rating, position });
    async function publish(items: ReturnType<typeof item>[]) {
        const response = await page.request.post('/api/lists', { data: { items } });
        expect(response.status()).toBe(201);
        const { id } = await response.json();
        expect((await page.request.post(`/api/lists/${id}/publish`)).status()).toBe(200);
        return id as number;
    }
    const original = await publish([item(1, 'STRONG_BUY', 0), item(2, 'BUY', 1)]);
    const updated = await publish([item(2, 'STRONG_BUY', 0)]);
    await page.request.post('/api/lists', { data: { items: [item(1, 'STRONG_SELL', 0)] } });
    await page.goto('/trending');
    await expect(page.getByRole('heading', { name: 'How the score works', exact: true })).toBeVisible();
    await expect(page.getByText('Each investor contributes', { exact: false })).toBeVisible();
    const rows = page.getByRole('row');
    await expect(rows.nth(1).getByRole('link')).toHaveText('AAPL');
    await expect(rows.nth(1).getByRole('cell').nth(1)).toHaveText('3');
    await expect(rows.nth(1).getByRole('cell').nth(1)).toHaveClass('change-positive');
    await expect(rows.nth(2).getByRole('cell').nth(1)).toHaveText('2');
    await expect(rows.nth(2).getByText('-5.00%', { exact: true })).toHaveClass('change-negative');

    expect((await page.request.delete(`/api/lists/${updated}`)).status()).toBe(204);
    await page.reload();
    await expect(rows.nth(2).getByRole('cell').nth(1)).toHaveText('1');
    expect((await page.request.delete(`/api/lists/${original}`)).status()).toBe(204);
    await page.reload();
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1).getByRole('cell').nth(1)).toHaveText('1');
});

test('finds investors and keeps private portfolio details out of other sessions', async ({ page, browser, baseURL }) => {
    const member = await signIn(page.request, 'Hidden Investor');
    expect((await page.request.patch('/api/account', { data: { sharePortfolio: false } })).status()).toBe(200);
    expect((await page.request.post('/api/trades', { data: { stockId: 1, side: 'BUY', shares: 1 } })).status()).toBe(201);
    const own = await page.request.get(`/api/investors/${member.id}`);
    expect(await own.json()).toMatchObject({ portfolioPrivate: true, positions: [{ shares: 1 }] });
    const visitor = await browser.newContext({ baseURL });
    try {
        const guest = await visitor.newPage();
        await guest.goto('/investors');
        await expect(guest.getByRole('heading', { name: 'Leaderboard' })).toBeVisible();
        await guest.getByLabel('Find investor by username').fill('hidden');
        await guest.getByLabel('Find investor by username').press('Enter');
        await expect(guest.getByRole('row')).toHaveCount(2);
        await expect(guest.getByRole('row').last()).toContainText('Private');
        await guest.getByRole('link', { name: 'Hidden Investor' }).click();
        await expect(guest.getByText('This investor has chosen to keep their portfolio private.')).toBeVisible();
        await expect(guest.getByRole('heading', { name: 'Holdings' })).toHaveCount(0);
        const result = await guest.request.get(`/api/investors/${member.id}`);
        const body = await result.json();
        expect(body).toMatchObject({ totalReturn: null, rank: null, publishedLists: [] });
        expect(body).not.toHaveProperty('positions');
        expect(body).not.toHaveProperty('email');
        await guest.getByRole('link', { name: 'Back to Investors' }).click();
        await guest.getByRole('link', { name: 'Market Analyst' }).click();
        await expect(guest.getByRole('heading', { name: 'Holdings' })).toBeVisible();
        await expect(guest.getByText('Public technology picks')).toBeVisible();
        await expect(guest.getByText('Private investment notes')).toHaveCount(0);
    } finally {
        await visitor.close();
    }
});

test('counts every published rating in stock research while trending uses the latest per author', async ({ page }) => {
    await signIn(page.request, 'Rating History');
    for (const [rating, targetPrice] of [['BUY', 120], ['HOLD', 140]] as const) {
        const response = await page.request.post('/api/lists', { data: {
            items: [{ stockId: 2, rating, targetPrice, position: 0 }]
        } });
        const { id } = await response.json();
        expect((await page.request.post(`/api/lists/${id}/publish`)).status()).toBe(200);
    }
    await page.request.post('/api/lists', { data: {
        items: [{ stockId: 2, rating: 'STRONG_SELL', targetPrice: 1, position: 0 }]
    } });
    const stock = await (await page.request.get('/api/stocks/2')).json();
    expect(stock.ratingSummary).toMatchObject({ buy: 1, hold: 1, strongSell: 0, averageTargetPrice: 130 });
    const trending = await (await page.request.get('/api/trending')).json();
    expect(trending.items.find((item: { stock: { id: number } }) => item.stock.id === 2))
        .toMatchObject({ score: 0, investorCount: 1, bullishCount: 0, bearishCount: 0 });
    await page.goto('/stocks/MSFT');
    const ratings = page.getByRole('heading', { name: 'Investor Ratings' }).locator('..');
    await expect(ratings.getByText('Buy', { exact: true }).locator('..')).toContainText('1');
    await expect(ratings.getByText('Hold', { exact: true }).locator('..')).toContainText('1');
    await expect(ratings.getByText('$130.00')).toBeVisible();
});
