import type { Locator } from '@playwright/test';
import { expect, signIn, test } from './fixtures';

async function add(editor: Locator, symbol: string) {
    await editor.getByLabel('Find stock').fill(symbol);
    await editor.getByRole('combobox', { name: 'Stock', exact: true })
        .selectOption({ label: symbol === 'AAPL' ? 'AAPL · Apple' : 'MSFT · Microsoft' });
    await editor.getByRole('button', { name: 'Add Stock' }).click();
}

test('edits a draft, reverses and reapplies ordering, then publishes immutable recommendations', async ({ page }) => {
    await signIn(page.request, 'Recommendation Editor');
    await page.goto('/lists');
    await page.getByRole('button', { name: 'Create List' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit List' });
    await editor.getByRole('button', { name: 'Publish' }).click();
    await expect(editor.getByRole('alert')).toHaveText('Add at least one stock before publishing.');
    await editor.getByLabel('Description').fill('Technology review');
    await editor.getByLabel('Find stock').fill('n');
    await expect(editor.getByRole('combobox', { name: 'Stock', exact: true }).locator('option')).toHaveText([
        'Select a stock', 'NOP · No Price', 'QQQ · Nasdaq ETF'
    ]);
    await add(editor, 'AAPL');
    await add(editor, 'MSFT');
    await editor.getByLabel('Rating for AAPL').selectOption('STRONG_BUY');
    await editor.getByLabel('Target price for AAPL').fill('125');
    await editor.getByLabel('Note for AAPL').fill('Long-term view');
    await editor.getByRole('button', { name: 'Move MSFT up' }).click();
    await expect(editor.locator('legend')).toHaveText(['MSFT', 'AAPL']);
    await editor.getByRole('button', { name: 'Undo' }).click();
    await expect(editor.locator('legend')).toHaveText(['AAPL', 'MSFT']);
    await editor.getByRole('button', { name: 'Redo' }).click();
    await expect(editor.locator('legend')).toHaveText(['MSFT', 'AAPL']);
    await editor.getByRole('button', { name: 'Save Draft' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByText('Technology review')).toBeVisible();

    await page.getByRole('button', { name: 'Edit Draft' }).click();
    await expect(editor.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await expect(editor.getByLabel('Rating for AAPL')).toHaveValue('STRONG_BUY');
    await editor.getByRole('button', { name: 'Publish' }).click();
    await expect(editor).toBeHidden();
    await expect(page.getByRole('button', { name: 'Edit Draft' })).toHaveCount(0);
    const id = new URL(page.url()).pathname.split('/').at(-1);
    expect((await page.request.patch(`/api/lists/${id}`, { data: { items: [] } })).status()).toBe(409);
    const detail = await page.request.get(`/api/lists/${id}`);
    expect((await detail.json()).items.map((item: { symbol: string }) => item.symbol)).toEqual(['MSFT', 'AAPL']);
});

test('adds a stock from research to a new draft and refuses a duplicate', async ({ page }) => {
    await signIn(page.request, 'Stock Recommender');
    await page.goto('/stocks/AAPL');
    await page.getByRole('button', { name: 'Add to List', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Add AAPL to List' });
    await dialog.getByLabel('Rating').selectOption('SELL');
    await dialog.getByRole('button', { name: 'Add to List' }).click();
    await expect(page).toHaveURL(/\/lists\/\d+$/);
    await expect(page.getByRole('link', { name: 'AAPL', exact: true })).toBeVisible();
    const draftId = new URL(page.url()).pathname.split('/').at(-1)!;
    await expect(page.getByRole('row').last()).toContainText('Sell');
    await page.goto('/stocks/AAPL');
    await page.getByRole('button', { name: 'Add to List', exact: true }).click();
    await dialog.getByLabel('Draft list').selectOption(draftId);
    await dialog.getByRole('button', { name: 'Add to List' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('A stock can only appear once in a list.');
});

test('reopens the saved draft without waiting for a delayed list refresh', async ({ page }) => {
    await signIn(page.request, 'Patient Editor');
    let delayReads = false;
    let release = () => {};
    const wait = new Promise<void>(resolve => { release = resolve; });
    await page.route(/\/api\/lists\/\d+$/, async route => {
        if (delayReads && route.request().method() === 'GET') await wait;
        await route.continue();
    });
    try {
        await page.goto('/lists');
        await page.getByRole('button', { name: 'Create List' }).click();
        const edit = page.getByRole('dialog', { name: 'Edit List' });
        await edit.getByLabel('Description').fill('My saved revision');
        delayReads = true;
        await edit.getByRole('button', { name: 'Save Draft' }).click();
        await expect(edit).toBeHidden();
        await page.getByRole('button', { name: 'Edit Draft' }).click();
        await expect(edit.getByLabel('Description')).toHaveValue('My saved revision', { timeout: 1500 });
        await edit.getByLabel('Description').fill('Discard this');
        await edit.getByRole('button', { name: 'Cancel' }).click();
        await page.getByRole('button', { name: 'Edit Draft' }).click();
        await expect(edit.getByLabel('Description')).toHaveValue('My saved revision');
        await expect(edit.getByRole('button', { name: 'Undo' })).toBeDisabled();
    } finally {
        release();
    }
});

test('keeps comment and editor identities distinct when reopening and switching drafts', async ({ page }) => {
    const keyWarnings: string[] = [];
    page.on('console', message => {
        if (message.type() === 'error' && /same key|unique.*key/i.test(message.text())) keyWarnings.push(message.text());
    });
    await signIn(page.request, 'Editor Identity');
    await page.goto('/lists');
    await page.getByRole('button', { name: 'Create List' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit List' });
    await expect(editor).toBeVisible();
    const firstId = new URL(page.url()).pathname.split('/').at(-1)!;
    await editor.getByLabel('Description').fill('First draft');
    await add(editor, 'AAPL');
    await editor.getByLabel('Target price for AAPL').fill('175');
    await editor.getByRole('button', { name: 'Save Draft' }).click();
    await expect(editor).toBeHidden();
    await page.getByRole('button', { name: 'Edit Draft' }).click();
    await expect(editor.getByLabel('Target price for AAPL')).toHaveValue('175');
    await editor.getByRole('button', { name: 'Cancel' }).click();
    const second = await (await page.request.post('/api/lists', { data: { description: 'Second draft' } })).json();
    await page.goto(`/lists/${second.id}`);
    await page.getByRole('button', { name: 'Edit Draft' }).click();
    await expect(editor.getByLabel('Description')).toHaveValue('Second draft');
    await expect(editor.locator('legend')).toHaveCount(0);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await page.goto(`/lists/${firstId}`);
    await page.getByRole('button', { name: 'Edit Draft' }).click();
    await expect(editor.getByLabel('Description')).toHaveValue('First draft');
    await expect(editor.getByLabel('Target price for AAPL')).toHaveValue('175');
    expect(keyWarnings, 'React keys must be unique across sibling comment/editor components').toEqual([]);
});
