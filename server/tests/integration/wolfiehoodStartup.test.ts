import request from 'supertest';
import { afterEach, expect, inject, it } from 'vitest';
import { closeDatabase, connectDatabase } from '../../src/db';
import { createWolfiehoodApp } from '../../src/wolfiehood/app';

afterEach(closeDatabase);

it('reports ready when Wolfiehood can query its database', async () => {
    connectDatabase(inject('databaseUrl'));

    await request(createWolfiehoodApp()).get('/api/health').expect(204);
});

it('reports unavailable without a database connection', async () => {
    const response = await request(createWolfiehoodApp()).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.text).toBe('');
});
