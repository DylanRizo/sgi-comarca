import type { CrmDuplicateCandidate, CrmPublicErrorCode } from '@sgi/contracts';

/**
 * Typed CRM domain failure. Application services throw only this (or let an
 * unexpected error through untouched); translating it to HTTP belongs to the
 * controller, so any other caller can map the same codes its own way.
 */
export class CrmError extends Error {
  constructor(
    readonly code: CrmPublicErrorCode,
    readonly duplicates: readonly CrmDuplicateCandidate[] = [],
  ) {
    super(code);
    this.name = 'CrmError';
  }
}
