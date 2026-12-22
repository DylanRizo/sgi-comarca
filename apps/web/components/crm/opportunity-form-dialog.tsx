'use client';

import {
  crmLimits,
  type CrmCustomerRef,
  type CrmOpportunityCard,
  type CrmOpportunityDetail,
  type CrmPersonRef,
  type CrmPipelineStageView,
} from '@sgi/contracts';
import { type FormEvent, useEffect, useState } from 'react';

import { CrmCustomerPicker } from '@/components/crm/crm-customer-picker';
import { useCrmCommand } from '@/lib/crm/use-crm-command';
import { crmApi, crmPipelineApi } from '@/lib/http/crm-api';
import { useModalDialog } from '@/lib/use-modal-dialog';
import { useAuth } from '@/providers/auth-provider';

const moneyPattern = /^(?:0|[1-9]\d{0,15})(?:\.\d{1,2})?$/u;

/** Create an opportunity, or edit an open one's title, owner and estimate. */
export function OpportunityFormDialog({
  customer,
  onCancel,
  onSaved,
  opportunity,
}: Readonly<{
  customer?: CrmCustomerRef;
  onCancel: () => void;
  onSaved: (opportunity: CrmOpportunityDetail) => void;
  opportunity?: CrmOpportunityCard;
}>) {
  const { state } = useAuth();
  const permissions =
    state.kind === 'authenticated' ? state.session.permissions : [];
  const canSeeMoney = permissions.includes('finances.read');
  const currentUserId =
    state.kind === 'authenticated' ? state.session.userId : '';
  const editing = opportunity !== undefined;
  const command = useCrmCommand();
  const [selected, setSelected] = useState<CrmCustomerRef | null>(
    customer ?? opportunity?.customer ?? null,
  );
  const [title, setTitle] = useState(opportunity?.title ?? '');
  const [stageId, setStageId] = useState('');
  const [ownerUserId, setOwnerUserId] = useState(
    editing ? (opportunity.owner?.id ?? '') : currentUserId,
  );
  const [amount, setAmount] = useState(opportunity?.estimatedAmount ?? '');
  const [closeDate, setCloseDate] = useState(
    opportunity?.expectedCloseDate ?? '',
  );
  const [stages, setStages] = useState<readonly CrmPipelineStageView[]>([]);
  const [owners, setOwners] = useState<readonly CrmPersonRef[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      crmPipelineApi.stages(controller.signal),
      crmApi.assignableUsers(controller.signal),
    ])
      .then(([loadedStages, loadedOwners]) => {
        if (controller.signal.aborted) return;
        setStages(loadedStages.filter((stage) => stage.outcome === 'OPEN'));
        setOwners(loadedOwners);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  function change(apply: () => void) {
    apply();
    command.changed();
  }

  const amountValid = !amount.trim() || moneyPattern.test(amount.trim());
  const canSubmit =
    selected !== null &&
    title.trim().length > 0 &&
    amountValid &&
    !command.submitting;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || !selected) return;
    const estimatedAmount = canSeeMoney ? amount.trim() || null : undefined;
    const saved = await command.run((csrf, key) =>
      opportunity
        ? crmPipelineApi.updateOpportunity(
            opportunity.id,
            {
              expectedCloseDate: closeDate || null,
              expectedVersion: opportunity.version,
              ownerUserId: ownerUserId || null,
              title: title.trim(),
              ...(estimatedAmount === undefined ? {} : { estimatedAmount }),
            },
            csrf,
            key,
          )
        : crmPipelineApi.createOpportunity(
            {
              customerId: selected.id,
              expectedCloseDate: closeDate || null,
              ownerUserId: ownerUserId || null,
              stageId: stageId || null,
              title: title.trim(),
              ...(estimatedAmount ? { estimatedAmount } : {}),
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
        aria-labelledby="crm-opportunity-title"
        aria-modal="true"
        className="adjustment-dialog crm-customer-dialog"
        ref={dialogRef}
        role="dialog"
      >
        <header>
          <h2 id="crm-opportunity-title">
            {editing ? 'Editar oportunidad' : 'Nueva oportunidad'}
          </h2>
          <p>
            Una oportunidad sigue una posible venta por el embudo. No reserva
            inventario ni crea la venta.
          </p>
        </header>
        <form className="work-form" noValidate onSubmit={submit}>
          <fieldset disabled={command.submitting}>
            {customer || editing ? (
              <p>
                <span className="detail-label">Ficha</span>
                <strong>
                  {selected?.displayName} · {selected?.customerNumber}
                </strong>
              </p>
            ) : (
              <CrmCustomerPicker
                onSelect={(picked) => change(() => setSelected(picked))}
                selected={selected}
              />
            )}
            <div className="sale-form-grid">
              <label className="filter-field">
                <span>Título</span>
                <input
                  maxLength={crmLimits.opportunityTitle}
                  onChange={(event) =>
                    change(() => setTitle(event.target.value))
                  }
                  placeholder="Qué quiere comprar"
                  value={title}
                />
              </label>
              {editing ? null : (
                <label className="filter-field">
                  <span>Etapa inicial</span>
                  <select
                    onChange={(event) =>
                      change(() => setStageId(event.target.value))
                    }
                    value={stageId}
                  >
                    <option value="">Primera etapa</option>
                    {stages.map((stage) => (
                      <option key={stage.id} value={stage.id}>
                        {stage.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="filter-field">
                <span>Responsable</span>
                <select
                  onChange={(event) =>
                    change(() => setOwnerUserId(event.target.value))
                  }
                  value={ownerUserId}
                >
                  <option value="">Sin asignar</option>
                  {owners.map((owner) => (
                    <option key={owner.id} value={owner.id}>
                      {owner.displayName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="filter-field">
                <span>Cierre esperado (opcional)</span>
                <input
                  onChange={(event) =>
                    change(() => setCloseDate(event.target.value))
                  }
                  type="date"
                  value={closeDate}
                />
              </label>
              {canSeeMoney ? (
                <label className="filter-field">
                  <span>Monto estimado C$ (opcional)</span>
                  <input
                    inputMode="decimal"
                    onChange={(event) =>
                      change(() => setAmount(event.target.value))
                    }
                    placeholder="0.00"
                    value={amount}
                  />
                </label>
              ) : null}
            </div>
            {!amountValid ? (
              <div className="form-feedback" data-tone="warning" role="status">
                El monto debe ser positivo, con máximo dos decimales.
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
              {command.submitting
                ? 'Guardando…'
                : editing
                  ? 'Guardar cambios'
                  : 'Crear oportunidad'}
            </button>
          </footer>
        </form>
      </section>
    </div>
  );
}
