import { isTransactionConflict } from './user-administration.service.js';

const MAX_TRANSACTION_ATTEMPTS = 3;

/**
 * Repeats a serializable transaction that a concurrent change to the same user,
 * such as a revocation or another login, aborted with nothing written. The
 * transaction must read again whatever it depends on, so that each attempt
 * decides on the current credential. The last conflict is not hidden.
 */
export async function retryOnTransactionConflict<Result>(
  transaction: () => Promise<Result>,
): Promise<Result> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await transaction();
    } catch (error) {
      if (
        attempt >= MAX_TRANSACTION_ATTEMPTS ||
        !isTransactionConflict(error)
      ) {
        throw error;
      }
    }
  }
}
