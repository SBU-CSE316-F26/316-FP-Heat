import { expect, test as base } from '@playwright/test';

const resetUrl = 'http://127.0.0.1:4200/test/reset';

export const test = base.extend<{ resetWolfiehood: void }>({
    resetWolfiehood: [async ({ request, context, baseURL }, use) => {
        const reset = await request.post(resetUrl);
        expect(reset.status(), 'reset the Wolfiehood test database').toBe(204);
        const origin = new URL(baseURL!).origin;
        await context.route('**/*', route => {
            if (new URL(route.request().url()).origin === origin) return route.continue();
            return route.abort();
        });
        await use();
    }, { auto: true }]
});

export { expect } from '@playwright/test';
