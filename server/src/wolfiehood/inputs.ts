import { InvalidFields } from './errors';
import { HttpError } from '../middleware/errorHandlers';

export const MAX_PAGE_SIZE = 100;

export function positiveId(value: unknown): number {
    const numeric = typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))
        ? Number(value) : NaN;
    if (!Number.isInteger(numeric) || numeric < 1 || numeric > 2147483647) {
        throw new HttpError(404, 'Resource not found.');
    }
    return numeric;
}

export function enumValue<T extends string>(value: unknown, choices: readonly T[], field: string, fallback: T): T {
    if (value === undefined) return fallback;
    if (typeof value === 'string' && choices.includes(value as T)) return value as T;
    throw new InvalidFields({ [field]: 'Choose a supported value.' });
}

export function pageValues(input: Record<string, unknown>) {
    function integer(value: unknown, fallback: number, maximum: number, field: string) {
        if (value === undefined) return fallback;
        if (typeof value === 'string' && /^\d+$/.test(value)) {
            const n = Number(value);
            if (n >= 1 && n <= maximum) return n;
        }
        throw new InvalidFields({ [field]: `Use a whole number from 1 to ${maximum}.` });
    }
    const page = integer(input.page, 1, 1000000, 'page');
    const pageSize = integer(input.pageSize, 20, MAX_PAGE_SIZE, 'pageSize');
    return { page, pageSize, offset: (page - 1) * pageSize };
}

export function searchValue(input: unknown, field: string, maximum = 120) {
    if (input === undefined) return '';
    if (typeof input === 'string' && input.trim().length <= maximum) return input.trim();
    throw new InvalidFields({ [field]: `Use no more than ${maximum} characters.` });
}
