'use client';

import {
  crmLimits,
  type CrmOpportunityCard,
  type CrmOpportunityDetail,
} from '@sgi/contracts';
import { type FormEvent, useState } from 'react';

import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';

/** Closing is final: a won or lost opportunity cannot move again. */
export function CloseOpportunityDialog({
  mode,
  onCancel,
  onClosed,
  opportunity,
}: Readonly<{
  mode: 'lose' | 'win';
  onCancel: () => void;
  onClosed: (opportunity: CrmOpportunityDetail) => void;
  opportunity: CrmOpportunityCard;
}>) {
  const command = useCrmCommand();
  const [reason, setReason] = useState('');
  const winning = mode === 'win';
  const canSubmit =
    (winning || reason.trim().length > 0) && !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const closed = await command.run((csrf, key) =>
      winning
        ? crmPipelineApi.win(
            opportunity.id,
            { expectedVersion: opportunity.version },
            csrf,
            key,
          )
        : crmPipelineApi.lose(
            opportunity.id,
            { expectedVersion: opportunity.version, reason: reason.trim() },
            csrf,
            key,
          ),
    );
    if (closed) onClosed(closed);
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !command.submitting);
  const title = winning ? 'Marcar como ganada' : 'Marcar como perdida';

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-close-opportunity-title"
        aria-modal="true"
        className="adjustment-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-close-opportunity-title">{title}</h2>
          <p>
            {opportunity.title} · {opportunity.customer.displayName}. Cerrar una
            oportunidad es definitivo y no crea ni modifica ventas.
          </p>
        </header>
        <form className="work-form" onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            {winning ? null : (
              <label className="filter-field">
                <span>Motivo de la pérdida</span>
                <input
                  maxLength={crmLimits.lostReason}
                  onChange={(event) => {
                    setReason(event.target.value);
                    command.changed();
                  }}
                  required
                  value={reason}
                />
              </label>
            )}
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
              Cancelar
            </button>
            <button
              className={winning ? 'primary-button' : 'danger-button'}
              disabled={!canSubmit}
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
