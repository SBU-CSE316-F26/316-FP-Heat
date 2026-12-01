import { expect, signIn, test } from './fixtures';

test('guests see discussion and likes without mutation controls', async ({ page }) => {
    await page.goto('/lists/1');
    await expect(page.getByText('Log in to join the discussion.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Like List' })).toHaveCount(0);
    await expect(page.getByText('0 likes · 0 comments', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Post Comment' })).toHaveCount(0);
    expect((await page.request.put('/api/lists/1/like')).status()).toBe(401);
    expect((await page.request.post('/api/lists/1/comments', { data: { body: 'unauthorized' } })).status()).toBe(401);
});

test('likes are idempotent and list comment edits and deletion respect ownership', async ({ page, browser, baseURL }) => {
    await signIn(page.request, 'Discussion Owner');
    await page.goto('/lists/1');
    const likeButton = page.getByRole('button', { name: 'Like List (0)', exact: true });
    const unlikeButton = page.getByRole('button', { name: 'Unlike List (1)', exact: true });
    await likeButton.click();
    await expect(unlikeButton).toHaveAttribute('aria-pressed', 'true');
    expect(await (await page.request.put('/api/lists/1/like')).json()).toEqual({ likeCount: 1, likedByCurrentUser: true });
    await unlikeButton.click();
    await expect(likeButton).toBeVisible();

    const text = '<b>Plain discussion</b>';
    await page.getByRole('textbox', { name: 'Comment', exact: true }).fill(text);
    await page.getByRole('button', { name: 'Post Comment' }).click();
    await expect(page.getByText(text, { exact: true })).toBeVisible();
    const root = (await (await page.request.get('/api/lists/1/comments')).json()).items[0];
    const visitor = await browser.newContext({ baseURL });
    try {
        await signIn(visitor.request, 'Discussion Visitor');
        expect((await visitor.request.patch(`/api/comments/${root.id}`, { data: { body: 'Wrong author' } })).status()).toBe(403);
        expect((await visitor.request.delete(`/api/comments/${root.id}`)).status()).toBe(403);
        const reply = await visitor.request.post(`/api/comments/${root.id}/replies`, { data: { body: 'A reply from the visitor' } });
        expect(reply.status()).toBe(201);
        expect((await visitor.request.post(`/api/comments/${(await reply.json()).id}/replies`, {
            data: { body: 'Too deep' }
        })).status()).toBe(409);
    } finally {
        await visitor.close();
    }
    await page.reload();
    await expect(page.getByText('A reply from the visitor')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reply', exact: true })).toHaveCount(1);
    await page.getByRole('button', { name: 'Edit comment' }).click();
    await page.getByRole('textbox', { name: 'Edit comment' }).fill('Updated discussion');
    await page.getByRole('button', { name: 'Save Comment' }).click();
    await expect(page.getByText('Updated discussion')).toBeVisible();
    await expect(page.getByText('(edited)', { exact: false })).toBeVisible();
    await page.getByRole('button', { name: 'Delete comment', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Delete Comment' });
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByText('A reply from the visitor')).toBeVisible();
    await page.getByRole('button', { name: 'Delete comment', exact: true }).click();
    await dialog.getByRole('button', { name: 'Confirm Delete Comment' }).click();
    await expect(page.getByText('No comments yet.')).toBeVisible();
    await expect(page.getByText('A reply from the visitor')).toHaveCount(0);
});

test('adds stock replies, rejects invalid text and sorts top-level comments by likes', async ({ page }) => {
    await signIn(page.request, 'Stock Discussant');
    const first = await page.request.post('/api/stocks/1/comments', { data: { body: 'First reply target' } });
    expect(first.status()).toBe(201);
    const { id } = await first.json();
    await page.request.post('/api/stocks/1/comments', { data: { body: 'Newer comment' } });
    for (const body of ['  ', 'b'.repeat(1001)]) {
        expect((await page.request.post('/api/stocks/1/comments', { data: { body } })).status()).toBe(400);
    }
    await page.goto('/stocks/AAPL');
    const cards = page.locator('article.comment:not(.reply)');
    await expect(cards.first()).toContainText('Newer comment');
    const target = cards.filter({ hasText: 'First reply target' });
    await target.getByRole('button', { name: 'Reply' }).click();
    await target.getByRole('textbox', { name: 'Reply', exact: true }).fill('Nested reply');
    await target.getByRole('button', { name: 'Post Reply' }).click();
    await expect(target.locator('.reply')).toContainText('Nested reply');
    await target.getByRole('button', { name: 'Like comment', exact: true }).first().click();
    await expect(target.getByRole('button', { name: 'Unlike comment' })).toBeVisible();
    expect(await (await page.request.put(`/api/comments/${id}/like`)).json()).toMatchObject({ likeCount: 1 });
    await page.getByRole('combobox', { name: 'Sort comments' }).selectOption('mostLiked');
    await expect(cards.first()).toContainText('First reply target');
    await cards.first().getByRole('button', { name: 'Unlike comment' }).click();
    await expect(cards.filter({ hasText: 'First reply target' }).getByRole('button', { name: 'Unlike comment' })).toHaveCount(0);
});
