'use client';

import {
  crmInteractionKinds,
  crmLimits,
  type CrmCustomerRef,
  type CrmInteractionDirection,
  type CrmInteractionKind,
  type CrmInteractionView,
  type CrmOpportunityCard,
} from '@sgi/contracts';
import { type FormEvent, useState } from 'react';

import {
  managuaDay,
  managuaInstant,
  managuaTime,
} from '@/lib/crm/managua-time';
import { interactionKindLabel } from '@/lib/crm/presentation';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';

/** Add one entry to the customer's timeline. Entries are never edited. */
export function InteractionFormDialog({
  customer,
  onCancel,
  onSaved,
  opportunities,
}: Readonly<{
  customer: CrmCustomerRef;
  onCancel: () => void;
  onSaved: (interaction: CrmInteractionView) => void;
  opportunities: readonly CrmOpportunityCard[];
}>) {
  const command = useCrmCommand();
  const [kind, setKind] = useState<CrmInteractionKind>('WHATSAPP');
  const [direction, setDirection] =
    useState<Exclude<CrmInteractionDirection, 'INTERNAL'>>('INBOUND');
  const [day, setDay] = useState(() => managuaDay(new Date()));
  const [time, setTime] = useState(() => managuaTime(new Date()));
  const [summary, setSummary] = useState('');
  const [opportunityId, setOpportunityId] = useState('');

  function change(apply: () => void) {
    apply();
    command.changed();
  }

  const occurredAt = managuaInstant(day, time);
  const canSubmit =
    summary.trim().length > 0 && occurredAt !== null && !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !occurredAt) return;
    const saved = await command.run((csrf, key) =>
      crmPipelineApi.recordInteraction(
        customer.id,
        {
          direction: kind === 'NOTE' ? 'INTERNAL' : direction,
          kind,
          occurredAt,
          opportunityId: opportunityId || null,
          summary: summary.trim(),
        },
        csrf,
        key,
      ),
    );
    if (saved) onSaved(saved);
  }

  const dialogRef = useModalDialog<HTMLElement>(onCancel, !command.submitting);

  return (
    <div className="modal-backdrop">
      <section
        aria-labelledby="crm-interaction-title"
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-interaction-title">Registrar interacción</h2>
          <p>
            {customer.displayName}. Lo registrado no se edita; para corregir,
            agrega una nota nueva.
          </p>
        </header>
        <form className="work-form" noValidate onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Medio</span>
                <select
                  onChange={(event) =>
                    change(() =>
                      setKind(event.target.value as CrmInteractionKind),
                    )
                  }
                  value={kind}
                >
                  {crmInteractionKinds.map((entry) => (
                    <option key={entry} value={entry}>
                      {interactionKindLabel(entry)}
                    </option>
                  ))}
                </select>
              </label>
              {kind === 'NOTE' ? null : (
                <label className="filter-field">
                  <span>Sentido</span>
                  <select
                    onChange={(event) =>
                      change(() =>
                        setDirection(
                          event.target.value === 'OUTBOUND'
                            ? 'OUTBOUND'
                            : 'INBOUND',
                        ),
                      )
                    }
                    value={direction}
                  >
                    <option value="INBOUND">Recibida del cliente</option>
                    <option value="OUTBOUND">Enviada al cliente</option>
                  </select>
                </label>
              )}
              <label className="filter-field">
                <span>Fecha</span>
                <input
                  onChange={(event) => change(() => setDay(event.target.value))}
                  type="date"
                  value={day}
                />
              </label>
              <label className="filter-field">
                <span>Hora (Managua)</span>
                <input
                  onChange={(event) =>
                    change(() => setTime(event.target.value))
                  }
                  type="time"
                  value={time}
                />
              </label>
              {opportunities.length > 0 ? (
                <label className="filter-field">
                  <span>Oportunidad (opcional)</span>
                  <select
                    onChange={(event) =>
                      change(() => setOpportunityId(event.target.value))
                    }
                    value={opportunityId}
                  >
                    <option value="">Ninguna</option>
                    {opportunities.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            <label className="filter-field">
              <span>Resumen</span>
              <textarea
                maxLength={crmLimits.interactionSummary}
                onChange={(event) =>
                  change(() => setSummary(event.target.value))
                }
                rows={4}
                value={summary}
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
              Cancelar
            </button>
            <button
              className="primary-button"
              disabled={!canSubmit}
              type="submit"
            >
              {command.submitting ? 'Guardando…' : 'Registrar'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
