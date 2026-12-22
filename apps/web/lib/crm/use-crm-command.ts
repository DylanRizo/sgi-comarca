'use client';

import { useCallback, useRef, useState } from 'react';

import { crmMutationError } from '@/lib/crm/presentation';
import { useAuth } from '@/providers/auth-provider';

/**
 * One idempotent CRM command at a time. The key survives a failed attempt, so
 * retrying an uncertain response replays it instead of duplicating it; any
 * change to the intent calls `changed()` for a fresh key.
 */
export function useCrmCommand() {
  const { getCsrfToken } = useAuth();
  const keyRef = useRef<string>(crypto.randomUUID());
  const busyRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changed = useCallback(() => {
    keyRef.current = crypto.randomUUID();
    setError(null);
  }, []);

  const run = useCallback(
    async <T>(
      command: (csrfToken: string, idempotencyKey: string) => Promise<T>,
    ): Promise<T | null> => {
      if (busyRef.current) return null;
      busyRef.current = true;
      setSubmitting(true);
      setError(null);
      try {
        const result = await command(await getCsrfToken(), keyRef.current);
        keyRef.current = crypto.randomUUID();
        return result;
      } catch (commandError) {
        setError(crmMutationError(commandError));
        return null;
      } finally {
        busyRef.current = false;
        setSubmitting(false);
      }
    },
    [getCsrfToken],
  );

  return { changed, error, run, submitting };
}
