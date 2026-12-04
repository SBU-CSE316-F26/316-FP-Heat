import { expect, signIn, test } from './fixtures';

test('resets activity and sessions through the sample generator while preserving market research', async ({ page }) => {
    const stock = await (await page.request.get('/api/stocks/1')).json();
    const overview = await (await page.request.get('/api/markets/overview')).json();
    const initialList = await (await page.request.get('/api/lists/1')).json();
    await signIn(page.request, 'Reset Verification');
    expect((await page.request.post('/api/trades', { data: { stockId: 1, side: 'BUY', shares: 2 } })).status()).toBe(201);
    expect((await page.request.post('/api/lists/1/comments', { data: { body: 'Temporary activity' } })).status()).toBe(201);
    expect((await page.request.put('/api/lists/1/like')).status()).toBe(200);
    const draft = await (await page.request.post('/api/lists', { data: { description: 'Temporary draft' } })).json();
    expect((await page.request.post('http://127.0.0.1:4200/test/reset')).status()).toBe(204);
    expect((await page.request.get('/api/auth/me')).status()).toBe(401);
    expect((await page.request.get(`/api/lists/${draft.id}`)).status()).toBe(404);
    expect(await (await page.request.get('/api/stocks/1')).json()).toEqual(stock);
    expect(await (await page.request.get('/api/markets/overview')).json()).toEqual(overview);
    expect(await (await page.request.get('/api/lists/1')).json()).toEqual(initialList);
    expect((await page.request.post('/api/auth/login', { data: {
        email: 'reset.verification@example.test', password: 'wolfie-test-123'
    } })).status()).toBe(401);
    expect((await page.request.post('/api/auth/login', { data: {
        email: 'analyst@example.test', password: 'market-analyst-456'
    } })).status()).toBe(200);
    expect(await (await page.request.get('/api/portfolio')).json()).toMatchObject({ cash: 100000, positions: [], trades: [] });
});
