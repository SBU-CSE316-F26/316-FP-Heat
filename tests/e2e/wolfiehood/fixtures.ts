import { expect, test as base } from '@playwright/test';
import pg from 'pg';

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

export async function seedWolfiehood(sql: string, values: unknown[] = []) {
    const client = new pg.Client({
        host: '127.0.0.1', port: Number(process.env.E2E_DATABASE_PORT ?? 54100),
        database: 'wolfiehood_test', user: 'postgres', password: 'postgres'
    });
    await client.connect();
    try {
        await client.query(sql, values);
    } finally {
        await client.end();
    }
}

export async function signIn(request: import('@playwright/test').APIRequestContext, username = 'Test Investor') {
    const email = username.toLowerCase().replace(/\W+/g, '.') + '@example.test';
    const password = 'wolfie-test-123';
    const registration = await request.post('/api/auth/register', { data: {
        email, username, password, passwordConfirmation: password
    } });
    expect(registration.status()).toBe(201);
    const login = await request.post('/api/auth/login', { data: { email, password } });
    expect(login.status()).toBe(200);
    return (await login.json()).user as { id: number; username: string };
}
