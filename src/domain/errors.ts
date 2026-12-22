export type ErrorCode = 'INVALID_ARGUMENT' | 'NOT_FOUND' | 'DATA_UNAVAILABLE' | 'INTERNAL_ERROR' | 'RESPONSE_TOO_LARGE';
export class KnowledgeError extends Error {
  constructor(public readonly code: ErrorCode, message: string) { super(message); }
}
export function failure(error: unknown) {
  return { ok: false as const, error: error instanceof KnowledgeError
    ? { code: error.code, message: error.message }
    : { code: 'INTERNAL_ERROR' as const, message: 'Internal processing failed.' } };
}
