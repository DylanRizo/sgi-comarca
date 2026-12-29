import type { Prisma } from '@sgi/database';

/** Who asked, when it was not a person in the web app. */
export interface WriteOrigin {
  channel: 'MCP';
  integrationKeyId: string;
  tool: string;
}

/**
 * ADR-032. Lets a caller run a write inside its own transaction and leave its
 * origin in the audit trail. The web passes neither.
 */
export interface WriteContext {
  transaction?: Prisma.TransactionClient;
  origin?: WriteOrigin;
}
