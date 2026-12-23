'use client';

import type {
  CrmCustomerDetail,
  CrmFollowUpView,
  CrmInteractionView,
  CrmOpportunityCard,
} from '@sgi/contracts';
import { useEffect, useState } from 'react';

import { CloseFollowUpDialog } from '@/components/crm/close-follow-up-dialog';
import { FollowUpFormDialog } from '@/components/crm/follow-up-form-dialog';
import { InteractionFormDialog } from '@/components/crm/interaction-form-dialog';
import { OpportunityFormDialog } from '@/components/crm/opportunity-form-dialog';
import {
  directionLabel,
  formatCrmDateTime,
  formatCrmMoney,
  interactionKindLabel,
  outcomeBadge,
} from '@/lib/crm/presentation';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { useAuth } from '@/providers/auth-provider';

interface Loaded {
  opportunities: readonly CrmOpportunityCard[];
  followUps: readonly CrmFollowUpView[];
  interactions: readonly CrmInteractionView[];
  interactionTotal: number;
}

type Dialog =
  | { kind: 'follow-up' }
  | { kind: 'opportunity' }
  | { kind: 'close-follow-up'; followUp: CrmFollowUpView };

/** ADR-027 CRM-2 sections of the customer record. */
export function CustomerCommercialSections({
  customer,
  onRecorded,
  onRecordingChange,
  recording,
}: Readonly<{
  customer: CrmCustomerDetail;
  onRecorded: () => void;
  onRecordingChange: (recording: boolean) => void;
  /** Also opened from the contacts, so the page owns this one dialog. */
  recording: boolean;
}>) {
  const { state } = useAuth();
  const canManage =
    state.kind === 'authenticated' &&
    state.session.permissions.includes('crm.manage') &&
    !customer.archived;
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const reference = {
    customerNumber: customer.customerNumber,
    displayName: customer.displayName,
    id: customer.id,
  };

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      crmPipelineApi.opportunities(
        { customerId: customer.id, pageSize: 50 },
        controller.signal,
      ),
      crmPipelineApi.followUps(
        { customerId: customer.id, pageSize: 50, status: 'PENDING' },
        controller.signal,
      ),
      crmPipelineApi.interactions(
        customer.id,
        { pageSize: 25 },
        controller.signal,
      ),
    ])
      .then(([opportunities, followUps, interactions]) => {
        if (controller.signal.aborted) return;
        setFailed(false);
        setData({
          followUps: followUps.items,
          interactionTotal: interactions.pagination.totalItems,
          interactions: interactions.items,
          opportunities: opportunities.items,
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [customer.id, reload]);

  function refresh(message: string) {
    setDialog(null);
    setNotice(message);
    setReload((value) => value + 1);
  }

  const open = data?.opportunities.filter((entry) => entry.status === 'OPEN');

  // The key keeps the typed text if the activity finishes loading meanwhile.
  const interactionDialog = recording ? (
    <InteractionFormDialog
      customer={reference}
      key="interaction"
      onCancel={() => onRecordingChange(false)}
      onSaved={() => {
        onRecordingChange(false);
        onRecorded();
        refresh('Interacción registrada.');
      }}
      opportunities={open ?? []}
    />
  ) : null;

  if (failed) {
    return (
      <>
        <div className="form-feedback" data-tone="error" role="alert">
          No se pudo cargar la actividad comercial.{' '}
          <button
            className="secondary-button"
            onClick={() => setReload((value) => value + 1)}
            type="button"
          >
            Reintentar
          </button>
        </div>
        {interactionDialog}
      </>
    );
  }
  if (!data) {
    return (
      <>
        <p className="field-help">Cargando actividad comercial…</p>
        {interactionDialog}
      </>
    );
  }

  return (
    <>
      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}

      <section className="detail-section" aria-labelledby="crm-opportunities">
        <div className="section-heading">
          <h2 id="crm-opportunities">Oportunidades</h2>
          {canManage ? (
            <button
              className="secondary-button"
              onClick={() => setDialog({ kind: 'opportunity' })}
              type="button"
            >
              Nueva oportunidad
            </button>
          ) : null}
        </div>
        {data.opportunities.length === 0 ? (
          <p className="field-help">Sin oportunidades registradas.</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Oportunidad</th>
                  <th>Estado</th>
                  <th>Responsable</th>
                  <th>Estimado</th>
                </tr>
              </thead>
              <tbody>
                {data.opportunities.map((entry) => {
                  const badge = outcomeBadge(entry.status);
                  return (
                    <tr key={entry.id}>
                      <td data-label="Oportunidad">
                        <div>
                          <strong>{entry.title}</strong>
                          <span className="detail-label">
                            {entry.opportunityNumber}
                          </span>
                        </div>
                      </td>
                      <td data-label="Estado">
                        <span
                          className="status-badge"
                          data-active={
                            badge.tone === 'active' ? 'true' : undefined
                          }
                          data-tone={
                            badge.tone === 'active' ? undefined : badge.tone
                          }
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td data-label="Responsable">
                        {entry.owner?.displayName ?? 'Sin asignar'}
                      </td>
                      <td data-label="Estimado">
                        {entry.estimatedAmount
                          ? formatCrmMoney(entry.estimatedAmount)
                          : '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="detail-section" aria-labelledby="crm-follow-ups">
        <div className="section-heading">
          <h2 id="crm-follow-ups">Seguimientos pendientes</h2>
          {canManage ? (
            <button
              className="secondary-button"
              onClick={() => setDialog({ kind: 'follow-up' })}
              type="button"
            >
              Nuevo seguimiento
            </button>
          ) : null}
        </div>
        {data.followUps.length === 0 ? (
          <p className="field-help">Sin seguimientos pendientes.</p>
        ) : (
          <ul className="crm-follow-up-list">
            {data.followUps.map((followUp) => (
              <li className="crm-follow-up" key={followUp.id}>
                <div>
                  <strong>{followUp.title}</strong>
                  <span className="detail-label">
                    {formatCrmDateTime(followUp.dueAt)} ·{' '}
                    {followUp.assignee.displayName}
                    {followUp.overdue ? ' · Vencido' : ''}
                  </span>
                </div>
                {canManage ? (
                  <button
                    aria-label={`Completar ${followUp.title}`}
                    className="secondary-button"
                    onClick={() =>
                      setDialog({ followUp, kind: 'close-follow-up' })
                    }
                    type="button"
                  >
                    Completar
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="detail-section" aria-labelledby="crm-activity">
        <div className="section-heading">
          <h2 id="crm-activity">Actividad</h2>
          {canManage ? (
            <button
              className="secondary-button"
              onClick={() => onRecordingChange(true)}
              type="button"
            >
              Registrar interacción
            </button>
          ) : null}
        </div>
        {data.interactions.length === 0 ? (
          <p className="field-help">Sin interacciones registradas.</p>
        ) : (
          <ol className="crm-timeline">
            {data.interactions.map((interaction) => (
              <li key={interaction.id}>
                <span className="detail-label">
                  {formatCrmDateTime(interaction.occurredAt)} ·{' '}
                  {interactionKindLabel(interaction.kind)}
                  {interaction.kind === 'NOTE'
                    ? ''
                    : ` · ${directionLabel(interaction.direction)}`}{' '}
                  · {interaction.actor.displayName}
                  {interaction.recordedVia === 'WEB'
                    ? ''
                    : ` · vía ${interaction.recordedVia}`}
                </span>
                {interaction.opportunity ? (
                  <span className="detail-label">
                    {interaction.opportunity.title}
                  </span>
                ) : null}
                <p className="crm-notes">{interaction.summary}</p>
              </li>
            ))}
          </ol>
        )}
        {data.interactionTotal > data.interactions.length ? (
          <p className="field-help">
            Se muestran las {data.interactions.length} más recientes de{' '}
            {data.interactionTotal}.
          </p>
        ) : null}
      </section>

      {dialog?.kind === 'opportunity' ? (
        <OpportunityFormDialog
          customer={reference}
          onCancel={() => setDialog(null)}
          onSaved={(saved) =>
            refresh(`Oportunidad ${saved.opportunityNumber} creada.`)
          }
        />
      ) : null}
      {dialog?.kind === 'follow-up' ? (
        <FollowUpFormDialog
          customer={reference}
          onCancel={() => setDialog(null)}
          onSaved={() => refresh('Seguimiento programado.')}
        />
      ) : null}
      {interactionDialog}
      {dialog?.kind === 'close-follow-up' ? (
        <CloseFollowUpDialog
          followUp={dialog.followUp}
          mode="complete"
          onCancel={() => setDialog(null)}
          onClosed={() => refresh('Seguimiento completado.')}
        />
      ) : null}
    </>
  );
}
