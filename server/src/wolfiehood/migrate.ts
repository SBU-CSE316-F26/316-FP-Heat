import { runMigrations } from '../migrate';

export function migrateWolfiehood() {
    return runMigrations(new URL('../../wolfiehood-migrations/', import.meta.url));
}
