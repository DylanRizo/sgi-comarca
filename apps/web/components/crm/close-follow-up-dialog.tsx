'use client';

import { crmLimits, type CrmFollowUpView } from '@sgi/contracts';
import { type FormEvent, useState } from 'react';

import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';

export function CloseFollowUpDialog({
  followUp,
  mode,
  onCancel,
  onClosed,
}: Readonly<{
  followUp: CrmFollowUpView;
  mode: 'cancel' | 'complete';
  onCancel: () => void;
  onClosed: (followUp: CrmFollowUpView) => void;
}>) {
  const command = useCrmCommand();
  const [note, setNote] = useState('');
  const completing = mode === 'complete';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const input = {
      expectedVersion: followUp.version,
      outcomeNote: note.trim() || null,
    };
    const closed = await command.run((csrf, key) =>
      completing
        ? crmPipelineApi.completeFollowUp(followUp.id, input, csrf, key)
        : crmPipelineApi.cancelFollowUp(followUp.id, input, csrf, key),
    );
    if (closed) onClosed(closed);
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !command.submitting);
  const title = completing ? 'Completar seguimiento' : 'Cancelar seguimiento';

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-close-follow-up-title"
        aria-modal="true"
        className="adjustment-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-close-follow-up-title">{title}</h2>
          <p>
            {followUp.title} · {followUp.customer.displayName}
          </p>
        </header>
        <form className="work-form" onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            <label className="filter-field">
              <span>
                {completing ? 'Resultado (opcional)' : 'Motivo (opcional)'}
              </span>
              <textarea
                maxLength={crmLimits.outcomeNote}
                onChange={(event) => {
                  setNote(event.target.value);
                  command.changed();
                }}
                rows={3}
                value={note}
              />
            </label>
            {command.error ? (
              <div className="form-feedback" data-tone="error" role="alert">
                {command.error}
              </div>
            ) : null}
          </fieldset>
          <footer className="dialog-actions">
            <button
              className="secondary-button"
              disabled={command.submitting}
              onClick={onCancel}
              type="button"
            >
              Volver
            </button>
            <button
              className={completing ? 'primary-button' : 'danger-button'}
              disabled={command.submitting}
              type="submit"
            >
              {command.submitting ? 'Guardando…' : title}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
