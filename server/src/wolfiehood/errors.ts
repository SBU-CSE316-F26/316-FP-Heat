import type { NextFunction, Request, Response } from 'express';
import { HttpError } from '../middleware/errorHandlers';

export class InvalidFields extends HttpError {
    constructor(public fields: Record<string, string>) {
        super(400, 'Check the submitted fields.');
    }
}

export function sendError(error: unknown, _req: Request, res: Response, next: NextFunction) {
    if (res.headersSent) return next(error);
    if (error instanceof InvalidFields) {
        return res.status(400).json({ error: error.message, fields: error.fields });
    }
    if (error instanceof HttpError) {
        return res.status(error.status).json({ error: error.message });
    }
    const status = (error as { status?: number } | null)?.status;
    if (status === 400 || status === 413) {
        return res.status(status).json({ error: status === 400 ? 'Invalid JSON.' : 'Request body is too large.', fields: {} });
    }
    console.error(error instanceof Error ? error.message : error);
    return res.status(500).json({ error: 'Something went wrong on the server.' });
}

export function readBody(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InvalidFields({});
    return value as Record<string, unknown>;
}
