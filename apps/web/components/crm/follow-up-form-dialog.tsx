'use client';

import {
  crmLimits,
  type CrmCustomerRef,
  type CrmFollowUpView,
  type CrmOpportunityCard,
  type CrmPersonRef,
} from '@sgi/contracts';
import { type FormEvent, useEffect, useState } from 'react';

import { CrmCustomerPicker } from '@/components/crm/crm-customer-picker';
import { managuaDay, managuaInstant } from '@/lib/crm/managua-time';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmApi, crmPipelineApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';
import { useAuth } from '@/providers/auth-provider';

/** Schedule an in-app reminder at a Managua date and time. */
export function FollowUpFormDialog({
  customer,
  onCancel,
  onSaved,
  opportunity,
}: Readonly<{
  customer?: CrmCustomerRef;
  onCancel: () => void;
  onSaved: (followUp: CrmFollowUpView) => void;
  opportunity?: CrmOpportunityCard;
}>) {
  const { state } = useAuth();
  const currentUserId =
    state.kind === 'authenticated' ? state.session.userId : '';
  const command = useCrmCommand();
  const [selected, setSelected] = useState<CrmCustomerRef | null>(
    customer ?? opportunity?.customer ?? null,
  );
  const [opportunityId, setOpportunityId] = useState(opportunity?.id ?? '');
  const [openOpportunities, setOpenOpportunities] = useState<
    readonly CrmOpportunityCard[]
  >([]);
  const [title, setTitle] = useState('');
  const [day, setDay] = useState(() => managuaDay(new Date()));
  const [time, setTime] = useState('09:00');
  const [assigneeUserId, setAssigneeUserId] = useState(currentUserId);
  const [people, setPeople] = useState<readonly CrmPersonRef[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    crmApi
      .assignableUsers(controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) setPeople(loaded);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const selectedId = selected?.id;
  useEffect(() => {
    if (!selectedId || opportunity) return;
    const controller = new AbortController();
    crmPipelineApi
      .opportunities(
        { customerId: selectedId, pageSize: 50, status: 'OPEN' },
        controller.signal,
      )
      .then((loaded) => {
        if (!controller.signal.aborted) setOpenOpportunities(loaded.items);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [opportunity, selectedId]);

  function change(apply: () => void) {
    apply();
    command.changed();
  }

  const dueAt = managuaInstant(day, time);
  const canSubmit =
    selected !== null &&
    title.trim().length > 0 &&
    dueAt !== null &&
    assigneeUserId !== '' &&
    !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selected || !dueAt) return;
    const saved = await command.run((csrf, key) =>
      crmPipelineApi.createFollowUp(
        {
          assigneeUserId,
          customerId: selected.id,
          dueAt,
          opportunityId: opportunityId || null,
          title: title.trim(),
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
        aria-labelledby="crm-follow-up-title"
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-follow-up-title">Nuevo seguimiento</h2>
          <p>
            El recordatorio aparece en Seguimientos y en el inicio de la persona
            asignada. No se envían mensajes externos.
          </p>
        </header>
        <form className="work-form" noValidate onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            {customer || opportunity ? (
              <p>
                <span className="detail-label">Ficha</span>
                <strong>
                  {selected?.displayName} · {selected?.customerNumber}
                </strong>
                {opportunity ? (
                  <span className="detail-label">
                    Oportunidad {opportunity.opportunityNumber}
                  </span>
                ) : null}
              </p>
            ) : (
              <CrmCustomerPicker
                onSelect={(picked) =>
                  change(() => {
                    setSelected(picked);
                    setOpportunityId('');
                    setOpenOpportunities([]);
                  })
                }
                selected={selected}
              />
            )}
            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Qué hacer</span>
                <input
                  maxLength={crmLimits.followUpTitle}
                  onChange={(event) =>
                    change(() => setTitle(event.target.value))
                  }
                  placeholder="Llamar, enviar fotos…"
                  value={title}
                />
              </label>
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
              <label className="filter-field">
                <span>Asignado a</span>
                <select
                  onChange={(event) =>
                    change(() => setAssigneeUserId(event.target.value))
                  }
                  value={assigneeUserId}
                >
                  {people.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.displayName}
                    </option>
                  ))}
                </select>
              </label>
              {!opportunity && openOpportunities.length > 0 ? (
                <label className="filter-field">
                  <span>Oportunidad (opcional)</span>
                  <select
                    onChange={(event) =>
                      change(() => setOpportunityId(event.target.value))
                    }
                    value={opportunityId}
                  >
                    <option value="">Ninguna</option>
                    {openOpportunities.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.title}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
            {dueAt === null ? (
              <div className="form-feedback" data-tone="warning" role="status">
                Indica una fecha y una hora válidas.
              </div>
            ) : null}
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
              {command.submitting ? 'Guardando…' : 'Programar seguimiento'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
