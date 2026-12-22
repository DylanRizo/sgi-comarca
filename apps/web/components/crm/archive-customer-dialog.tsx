'use client';

import { crmLimits, type CrmCustomerDetail } from '@sgi/contracts';
import { type FormEvent, useRef, useState } from 'react';

import { crmMutationError } from '@/lib/crm/presentation';
import { crmApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';
import { useAuth } from '@/providers/auth-provider';

/** Archiving hides the record without deleting it; it can be restored. */
export function ArchiveCustomerDialog({
  customer,
  onCancel,
  onArchived,
}: Readonly<{
  customer: CrmCustomerDetail;
  onCancel: () => void;
  onArchived: (customer: CrmCustomerDetail) => void;
}>) {
  const { getCsrfToken } = useAuth();
  const submissionRef = useRef(false);
  const idempotencyKeyRef = useRef(crypto.randomUUID());
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useModalDialog<HTMLElement>(onCancel, !submitting);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reason.trim() || submissionRef.current) return;
    submissionRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const archived = await crmApi.archive(
        customer.id,
        { expectedVersion: customer.version, reason: reason.trim() },
        await getCsrfToken(),
        idempotencyKeyRef.current,
      );
      onArchived(archived);
    } catch (archiveError) {
      setError(crmMutationError(archiveError));
    } finally {
      submissionRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-archive-title"
        aria-modal="true"
        className="adjustment-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-archive-title">Archivar {customer.displayName}</h2>
          <p>
            La ficha deja de aparecer en el directorio, pero no se borra: su
            historial se conserva y puede restaurarse.
          </p>
        </header>
        <form className="work-form" onSubmit={submit}>
          <fieldset disabled={submitting}>
            <label className="filter-field">
              <span>Motivo</span>
              <input
                maxLength={crmLimits.archiveReason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setError(null);
                  idempotencyKeyRef.current = crypto.randomUUID();
                }}
                required
                value={reason}
              />
            </label>
            {error ? (
              <div className="form-feedback" data-tone="error" role="alert">
                {error}
              </div>
            ) : null}
          </fieldset>
          <footer className="dialog-actions">
            <button
              className="secondary-button"
              disabled={submitting}
              onClick={onCancel}
              type="button"
            >
              Cancelar
            </button>
            <button
              className="danger-button"
              disabled={!reason.trim() || submitting}
              type="submit"
            >
              {submitting ? 'Archivando…' : 'Archivar ficha'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
