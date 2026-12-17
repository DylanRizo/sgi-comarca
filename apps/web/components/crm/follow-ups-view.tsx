'use client';

import type {
  CrmFollowUpStatus,
  CrmFollowUpView,
  PaginatedData,
} from '@sgi/contracts';
import type { Route } from 'next';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import { CloseFollowUpDialog } from '@/components/crm/close-follow-up-dialog';
import { FollowUpFormDialog } from '@/components/crm/follow-up-form-dialog';
import { PaginationControls } from '@/components/inventory/pagination-controls';
import { ReadState, RetryButton } from '@/components/inventory/read-state';
import { type FollowUpBucket, followUpBucket } from '@/lib/crm/managua-time';
import { formatCrmDateTime, followUpStatusLabel } from '@/lib/crm/presentation';
import { crmPipelineApi } from '@/lib/http/crm-api';
import { presentReadError } from '@/lib/inventory/read-error';
import { useAuth } from '@/providers/auth-provider';

const buckets: readonly { key: FollowUpBucket; title: string }[] = [
  { key: 'overdue', title: 'Vencidos' },
  { key: 'today', title: 'Hoy' },
  { key: 'week', title: 'Próximos 7 días' },
  { key: 'later', title: 'Más adelante' },
];

type Closing = { followUp: CrmFollowUpView; mode: 'cancel' | 'complete' };

/** ADR-027 CRM-2: in-app reminders grouped by Managua calendar day. */
export function FollowUpsView() {
  const { refreshSession, state } = useAuth();
  const permissions =
    state.kind === 'authenticated' ? state.session.permissions : [];
  const userId = state.kind === 'authenticated' ? state.session.userId : '';
  const canManage = permissions.includes('crm.manage');
  const [mine, setMine] = useState(true);
  const [status, setStatus] = useState<CrmFollowUpStatus>('PENDING');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [data, setData] = useState<PaginatedData<CrmFollowUpView> | null>(null);
  const [creating, setCreating] = useState(false);
  const [closing, setClosing] = useState<Closing | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const scheduled = window.setTimeout(() => {
      crmPipelineApi
        .followUps(
          {
            page,
            pageSize: 100,
            status,
            ...(mine && userId ? { assigneeUserId: userId } : {}),
          },
          controller.signal,
        )
        .then((loaded) => {
          setError(null);
          setData(loaded);
        })
        .catch((requestError: unknown) => {
          if (controller.signal.aborted) return;
          setError(requestError);
          void refreshSession().catch(() => undefined);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 0);
    return () => {
      window.clearTimeout(scheduled);
      controller.abort();
    };
  }, [mine, page, refreshSession, reload, status, userId]);

  function refresh(message: string) {
    setNotice(message);
    setReload((value) => value + 1);
  }

  const now = new Date();
  const errorPresentation = error ? presentReadError(error) : null;
  const items = data?.items ?? [];

  function renderItem(followUp: CrmFollowUpView) {
    return (
      <li className="crm-follow-up" key={followUp.id}>
        <div>
          <strong>{followUp.title}</strong>
          <span className="detail-label">
            <Link
              className="table-link"
              href={`/crm/customers/${followUp.customer.id}` as Route}
            >
              {followUp.customer.displayName}
            </Link>
            {followUp.opportunity ? ` · ${followUp.opportunity.title}` : ''}
          </span>
          <span className="detail-label">
            {formatCrmDateTime(followUp.dueAt)} ·{' '}
            {followUp.assignee.displayName}
            {followUp.status === 'PENDING'
              ? ''
              : ` · ${followUpStatusLabel(followUp.status)}`}
          </span>
          {followUp.outcomeNote ? (
            <span className="crm-notes">{followUp.outcomeNote}</span>
          ) : null}
        </div>
        {canManage && followUp.status === 'PENDING' ? (
          <div className="crm-inline-actions">
            <button
              aria-label={`Completar ${followUp.title}`}
              className="secondary-button"
              onClick={() => setClosing({ followUp, mode: 'complete' })}
              type="button"
            >
              Completar
            </button>
            <button
              aria-label={`Cancelar ${followUp.title}`}
              className="link-button"
              onClick={() => setClosing({ followUp, mode: 'cancel' })}
              type="button"
            >
              Cancelar
            </button>
          </div>
        ) : null}
      </li>
    );
  }

  return (
    <main className="content-page" id="main-content">
      <header className="page-heading">
        <div>
          <p className="eyebrow">Comercial</p>
          <h1>Seguimientos</h1>
          <p>
            Recordatorios del equipo por día de Managua. Solo se muestran en el
            SGI; no se envían mensajes.
          </p>
        </div>
        <div className="page-heading-actions">
          {data ? (
            <span className="result-count">
              {data.pagination.totalItems} seguimientos
            </span>
          ) : null}
          {canManage ? (
            <button
              className="primary-button"
              onClick={() => setCreating(true)}
              type="button"
            >
              Nuevo seguimiento
            </button>
          ) : null}
        </div>
      </header>

      <div className="filter-bar crm-filters">
        <label className="filter-field">
          <span>Estado</span>
          <select
            onChange={(event) => {
              setLoading(true);
              setPage(1);
              setStatus(event.target.value as CrmFollowUpStatus);
            }}
            value={status}
          >
            <option value="PENDING">Pendientes</option>
            <option value="DONE">Completados</option>
            <option value="CANCELLED">Cancelados</option>
          </select>
        </label>
        <label className="checkbox-field">
          <input
            checked={mine}
            onChange={(event) => {
              setLoading(true);
              setPage(1);
              setMine(event.target.checked);
            }}
            type="checkbox"
          />
          <span>Solo los míos</span>
        </label>
      </div>

      {notice ? (
        <div className="form-feedback" data-tone="success" role="status">
          {notice}
        </div>
      ) : null}

      {loading && !data ? (
        <ReadState title="Cargando seguimientos">
          <p>Consultando los recordatorios…</p>
        </ReadState>
      ) : errorPresentation ? (
        <ReadState
          action={
            <RetryButton
              onRetry={() => {
                setLoading(true);
                setReload((value) => value + 1);
              }}
            />
          }
          title={errorPresentation.title}
          tone={errorPresentation.tone}
        >
          <p>{errorPresentation.message}</p>
        </ReadState>
      ) : items.length === 0 ? (
        <ReadState title="Sin seguimientos">
          <p>No hay seguimientos con estos filtros.</p>
        </ReadState>
      ) : status === 'PENDING' ? (
        buckets.map(({ key, title }) => {
          const entries = items.filter(
            (item) => followUpBucket(item.dueAt, now) === key,
          );
          if (entries.length === 0) return null;
          return (
            <section
              aria-labelledby={`crm-bucket-${key}`}
              className="detail-section"
              key={key}
            >
              <div className="section-heading">
                <h2 id={`crm-bucket-${key}`}>{title}</h2>
                <span
                  className="status-badge"
                  data-tone={key === 'overdue' ? 'cancelled' : undefined}
                >
                  {entries.length}
                </span>
              </div>
              <ul className="crm-follow-up-list">{entries.map(renderItem)}</ul>
            </section>
          );
        })
      ) : (
        <ul className="crm-follow-up-list">{items.map(renderItem)}</ul>
      )}
      {data && data.pagination.totalPages > 1 ? (
        <PaginationControls
          onPage={(next) => {
            setLoading(true);
            setPage(next);
          }}
          pagination={data.pagination}
        />
      ) : null}

      {creating ? (
        <FollowUpFormDialog
          onCancel={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            refresh('Seguimiento programado.');
          }}
        />
      ) : null}
      {closing ? (
        <CloseFollowUpDialog
          followUp={closing.followUp}
          mode={closing.mode}
          onCancel={() => setClosing(null)}
          onClosed={(closed) => {
            setClosing(null);
            refresh(
              `${closed.title}: ${followUpStatusLabel(closed.status).toLowerCase()}.`,
            );
          }}
        />
      ) : null}
    </main>
  );
}
